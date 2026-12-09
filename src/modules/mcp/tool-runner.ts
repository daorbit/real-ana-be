import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { McpAuthContext } from "../mcp-oauth/token.service.js";
import type { McpScope } from "../mcp-oauth/scopes.js";
import { revokeGrant } from "../mcp-oauth/grant.service.js";
import { isDenied, resolveAccessFor, type Access } from "../workspace/access.service.js";
import { APP_DISABLED_MESSAGE, appEnabled, type WorkspaceApp } from "../workspace/apps.service.js";
import { ROLE_RANK, type WorkspaceRole } from "../workspace/models/Membership.js";
import { overRateLimit } from "../security/rate-limit.service.js";
import { FormsServiceError } from "../../infra/http-client/forms-service.js";
import { captureServerError } from "../../infra/monitoring/sentry.js";
import { isAppError } from "../../shared/errors/index.js";
import { ToolError, ToolTimeoutError } from "./errors.js";
import { CALLS_PER_MINUTE, MAX_RESPONSE_CHARS, TOOL_TIMEOUT_MS, WRITES_PER_MINUTE } from "./limits.js";

export type ToolContext = Omit<McpAuthContext, "workspaceId"> & { workspaceId: string } & Access;

export type UserToolContext = McpAuthContext;

export type ToolWrite = "create" | "update";

export type ToolDef<S extends z.ZodRawShape> = {
  name: string;
  title: string;
  description: string;
  scope: McpScope;
  input: S;
  app?: WorkspaceApp;
  minimumRole?: WorkspaceRole;
  writes?: ToolWrite;
  run: (ctx: ToolContext, args: z.objectOutputType<S, z.ZodTypeAny>) => Promise<unknown>;
};

export type UserToolDef<S extends z.ZodRawShape> = Omit<ToolDef<S>, "run" | "app" | "minimumRole" | "writes"> & {
  run: (ctx: UserToolContext, args: z.objectOutputType<S, z.ZodTypeAny>) => Promise<unknown>;
};

const workspaceIdArg = z
  .string()
  .regex(/^[a-f0-9]{24}$/i, "workspaceId must be the 24-character id returned by list_workspaces")
  .describe("Workspace to read or change, from list_workspaces");

const READ_ANNOTATIONS: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const WRITE_ANNOTATIONS: Record<ToolWrite, ToolAnnotations> = {
  create: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  update: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

function textResult(text: string, isError = false): CallToolResult {
  return { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) };
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ToolTimeoutError()), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

function logCall(auth: McpAuthContext, tool: string, started: number, outcome: string) {
  console.info(
    JSON.stringify({
      evt: "mcp_tool_call",
      tool,
      outcome,
      ms: Date.now() - started,
      grant: auth.grantId,
      user: auth.userId,
      workspace: auth.workspaceId,
      client: auth.clientId,
    }),
  );
}

function describeFailure(err: unknown): { message: string; outcome: string; unexpected: boolean } {
  if (err instanceof ToolError) return { message: err.message, outcome: "invalid", unexpected: false };
  if (err instanceof ToolTimeoutError) {
    return { message: "This request took too long. Try a smaller page or a shorter date range.", outcome: "timeout", unexpected: false };
  }
  if (err instanceof FormsServiceError) {
    if (err.status === 404) return { message: "Not found in this workspace.", outcome: "not_found", unexpected: false };
    if (err.status === 503) return { message: "Forms are not configured on this server.", outcome: "unavailable", unexpected: false };
    if (err.status === 400) return { message: "The forms service rejected these arguments.", outcome: "invalid", unexpected: false };
    return { message: "The forms service is temporarily unavailable. Try again shortly.", outcome: "upstream_error", unexpected: err.status >= 500 };
  }
  if (isAppError(err) && err.status < 500) return { message: err.message, outcome: "refused", unexpected: false };
  return { message: "Something went wrong in Quantalog. Try again shortly.", outcome: "error", unexpected: true };
}

async function refusal(auth: McpAuthContext, name: string, scope: McpScope, writes: boolean, started: number) {
  if (!auth.scopes.includes(scope)) {
    logCall(auth, name, started, "forbidden");
    return textResult(`This connection was not granted the ${scope} permission.`, true);
  }

  if (await overRateLimit(`mcp:${auth.grantId}`, CALLS_PER_MINUTE, 60_000)) {
    logCall(auth, name, started, "rate_limited");
    return textResult(`Rate limit reached (${CALLS_PER_MINUTE} calls per minute). Wait a minute and try again.`, true);
  }

  if (writes && (await overRateLimit(`mcp-write:${auth.grantId}`, WRITES_PER_MINUTE, 60_000))) {
    logCall(auth, name, started, "rate_limited");
    return textResult(`Rate limit reached (${WRITES_PER_MINUTE} changes per minute). Wait a minute and try again.`, true);
  }

  return null;
}

async function finish(auth: McpAuthContext, name: string, started: number, work: Promise<unknown>): Promise<CallToolResult> {
  const data = await withTimeout(work, TOOL_TIMEOUT_MS);
  const text = JSON.stringify(data);
  if (text.length > MAX_RESPONSE_CHARS) {
    logCall(auth, name, started, "too_large");
    return textResult("The result is too large. Ask for fewer items per page or a narrower filter.", true);
  }
  logCall(auth, name, started, "ok");
  return textResult(text);
}

async function fail(auth: McpAuthContext, name: string, started: number, err: unknown): Promise<CallToolResult> {
  const failure = describeFailure(err);
  if (failure.unexpected) {
    await captureServerError(err, { method: "MCP", path: name, userId: auth.userId });
  }
  logCall(auth, name, started, failure.outcome);
  return textResult(failure.message, true);
}

function requestedWorkspace(auth: McpAuthContext, args: Record<string, unknown>): string | null {
  if (auth.workspaceId) return auth.workspaceId;
  return typeof args.workspaceId === "string" ? args.workspaceId.toLowerCase() : null;
}

export async function runTool<S extends z.ZodRawShape>(
  auth: McpAuthContext,
  def: ToolDef<S>,
  args: z.objectOutputType<S, z.ZodTypeAny>,
): Promise<CallToolResult> {
  const started = Date.now();
  try {
    const refused = await refusal(auth, def.name, def.scope, Boolean(def.writes), started);
    if (refused) return refused;

    const workspaceId = requestedWorkspace(auth, args as Record<string, unknown>);
    if (!workspaceId) {
      logCall(auth, def.name, started, "invalid");
      return textResult("Pass workspaceId. Call list_workspaces to see the workspaces you can use.", true);
    }

    const access = await resolveAccessFor(auth.userId, workspaceId, "viewer");
    if (isDenied(access)) {
      if (auth.workspaceId) {
        await revokeGrant(auth.grantId, "membership_removed");
        logCall(auth, def.name, started, "membership_removed");
        return textResult("This connection no longer has access to its workspace. Reconnect Quantalog in your AI app.", true);
      }
      logCall(auth, def.name, started, "not_found");
      return textResult("You are not a member of that workspace. Call list_workspaces for the ones you can use.", true);
    }

    if (def.minimumRole && ROLE_RANK[access.role] < ROLE_RANK[def.minimumRole]) {
      logCall(auth, def.name, started, "forbidden");
      return textResult(`This needs ${def.minimumRole} access to the workspace. You have ${access.role} access.`, true);
    }

    if (def.app && !appEnabled(access.workspace, def.app)) {
      logCall(auth, def.name, started, "app_disabled");
      return textResult(APP_DISABLED_MESSAGE[def.app], true);
    }

    return await finish(auth, def.name, started, def.run({ ...auth, ...access, workspaceId }, args));
  } catch (err) {
    return fail(auth, def.name, started, err);
  }
}

export async function runUserTool<S extends z.ZodRawShape>(
  auth: McpAuthContext,
  def: UserToolDef<S>,
  args: z.objectOutputType<S, z.ZodTypeAny>,
): Promise<CallToolResult> {
  const started = Date.now();
  try {
    const refused = await refusal(auth, def.name, def.scope, false, started);
    if (refused) return refused;
    return await finish(auth, def.name, started, def.run(auth, args));
  } catch (err) {
    return fail(auth, def.name, started, err);
  }
}

export function registerTool<S extends z.ZodRawShape>(server: McpServer, auth: McpAuthContext, def: ToolDef<S>) {
  if (!auth.scopes.includes(def.scope)) return;
  const inputSchema = auth.workspaceId ? def.input : { workspaceId: workspaceIdArg, ...def.input };
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: def.description,
      inputSchema,
      annotations: def.writes ? WRITE_ANNOTATIONS[def.writes] : READ_ANNOTATIONS,
    },
    ((args: z.objectOutputType<S, z.ZodTypeAny>) => runTool(auth, def, args)) as never,
  );
}

export function registerUserTool<S extends z.ZodRawShape>(server: McpServer, auth: McpAuthContext, def: UserToolDef<S>) {
  if (!auth.scopes.includes(def.scope)) return;
  server.registerTool(
    def.name,
    { title: def.title, description: def.description, inputSchema: def.input, annotations: READ_ANNOTATIONS },
    ((args: z.objectOutputType<S, z.ZodTypeAny>) => runUserTool(auth, def, args)) as never,
  );
}

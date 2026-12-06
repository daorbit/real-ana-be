import { Router, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { AnalyticsConnection } from "../../modules/google-analytics/models/AnalyticsConnection.js";
import {
  buildAnalyticsAuthorizeUrl,
  exchangeAnalyticsCode,
  hasAnalyticsScope,
  listAnalyticsProperties,
  missingAnalyticsConfig,
} from "../../infra/http-client/google-analytics.js";
import { fetchGoogleProfile } from "../../infra/http-client/search-console.js";
import { explainAnalyticsError } from "../../modules/google-analytics/analytics-token.js";
import { clearAnalyticsCache } from "../../modules/google-analytics/analytics-cache.js";
import { currentPlan } from "../../modules/billing/quota.service.js";
import { encryptSecret } from "../../shared/utils/crypto-box.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { AuthedRequest, jwtSecret, verifySessionToken } from "../middleware/auth.js";
import { isDenied, resolveAccess } from "../../modules/workspace/access.service.js";
import { renderOAuthPopup, studioBase } from "../oauth-popup.js";
import { cookieSessionToken } from "../session-cookie.js";

const router = Router();

const STATE_TTL = "10m";
const STATE_KIND = "google-analytics-oauth";

type StatePayload = {
  userId: string;
  workspaceId: string;
  nonce: string;
  kind: typeof STATE_KIND;
};

const REASON_TEXT: Record<string, string> = {
  not_signed_in: "Your session could not be verified. Sign in to Quantalog again, then retry.",
  not_configured:
    "Google Analytics is not set up on this deployment yet. An administrator needs to add the Google credentials.",
  demo: "Google Analytics cannot be connected from a demo session.",
  no_access: "You need admin access to this workspace to connect Google Analytics.",
  plan_required: "This workspace has no active plan. Choose a plan to connect Google Analytics.",
  invalid_state: "That connection attempt expired. Close this window and start again.",
  missing_code: "Google did not return an authorisation code. Please try again.",
  denied: "You cancelled the Google authorisation.",
  no_refresh_token:
    "Google did not finish granting long-term access. Please try again, and contact support if it keeps happening.",
  scope_declined:
    "Google Analytics access was not granted. Tick the Google Analytics permission on Google's consent screen.",
  google_failed: "Google could not complete the connection. Please try again.",
  save_failed: "The connection could not be saved. Please try again.",
};

function closePopup(res: Response, status: string, reason?: string, diagnostic?: string): void {
  const params = new URLSearchParams({ app: "google-analytics", googleAnalytics: status });
  if (status !== "connected" && reason) params.set("reason", reason);

  renderOAuthPopup(res, {
    source: "quantalog-google-analytics",
    title: "Google Analytics",
    status,
    reason,
    successTitle: "Google Analytics connected",
    failureTitle: "Could not connect Google Analytics",
    message: (reason && REASON_TEXT[reason]) || "Something went wrong connecting Google Analytics.",
    diagnostic,
    fallbackUrl: `${studioBase()}/app/apps?${params.toString()}`,
  });
}

async function onlyProperty(accessToken: string): Promise<{ propertyId: string; propertyName: string } | null> {
  try {
    const properties = await listAnalyticsProperties(accessToken);
    if (properties.length !== 1) return null;
    return { propertyId: properties[0].propertyId, propertyName: properties[0].displayName };
  } catch {
    return null;
  }
}

router.get(
  "/",
  asyncHandler(async (req: Request, res: Response) => {
    const missing = missingAnalyticsConfig();
    if (missing.length) {
      console.error(`[google-analytics] not configured — missing: ${missing.join(", ")}`);
      return closePopup(res, "error", "not_configured");
    }

    const token = cookieSessionToken(req);
    const workspaceId = String(req.query.workspaceId ?? "");
    if (!token) return closePopup(res, "error", "not_signed_in");
    if (!workspaceId) return closePopup(res, "error", "no_access");

    const session = await verifySessionToken(token);
    if (!session) return closePopup(res, "error", "not_signed_in");
    if (session.demo) return closePopup(res, "error", "demo");
    const userId = session.userId;

    const [access, plan] = await Promise.all([
      resolveAccess({ userId } as AuthedRequest, "admin", workspaceId),
      currentPlan(workspaceId),
    ]);
    if (isDenied(access)) return closePopup(res, "error", "no_access");
    if (!plan) return closePopup(res, "error", "plan_required");

    const state = jwt.sign(
      { userId, workspaceId, nonce: randomBytes(16).toString("hex"), kind: STATE_KIND } satisfies StatePayload,
      jwtSecret(),
      { expiresIn: STATE_TTL },
    );

    res.redirect(buildAnalyticsAuthorizeUrl(state));
  }),
);

router.get(
  "/callback",
  asyncHandler(async (req: Request, res: Response) => {
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    const error = String(req.query.error ?? "");

    if (error) return closePopup(res, "error", error === "access_denied" ? "denied" : "google_failed");

    let payload: StatePayload;
    try {
      const decoded = jwt.verify(state, jwtSecret()) as StatePayload;
      if (decoded.kind !== STATE_KIND) throw new Error("wrong token kind");
      payload = decoded;
    } catch {
      return closePopup(res, "error", "invalid_state");
    }

    if (!code) return closePopup(res, "error", "missing_code");

    const access = await resolveAccess({ userId: payload.userId } as AuthedRequest, "admin", payload.workspaceId);
    if (isDenied(access)) return closePopup(res, "error", "no_access");

    let tokens;
    try {
      tokens = await exchangeAnalyticsCode(code);
    } catch (err) {
      console.error("[google-analytics] code exchange failed:", err instanceof Error ? err.message : err);
      return closePopup(res, "error", "google_failed", explainAnalyticsError(err));
    }

    if (tokens.scope && !hasAnalyticsScope(tokens.scope)) return closePopup(res, "error", "scope_declined");
    if (!tokens.refreshToken) return closePopup(res, "error", "no_refresh_token");

    const [profile, single, existing] = await Promise.all([
      fetchGoogleProfile(tokens.accessToken),
      onlyProperty(tokens.accessToken),
      AnalyticsConnection.findOne({ workspaceId: payload.workspaceId }).select("googleUserId").lean(),
    ]);
    const sameAccount = Boolean(existing && profile && existing.googleUserId === profile.sub);

    try {
      await AnalyticsConnection.findOneAndUpdate(
        { workspaceId: payload.workspaceId },
        {
          workspaceId: payload.workspaceId,
          userId: payload.userId,
          googleUserId: profile?.sub ?? "",
          googleEmail: profile?.email ?? "",
          accessToken: encryptSecret(tokens.accessToken),
          refreshToken: encryptSecret(tokens.refreshToken),
          expiresAt: tokens.expiresAt,
          scope: tokens.scope,
          status: "active",
          statusMessage: "",
          ...(single ? single : sameAccount ? {} : { propertyId: "", propertyName: "" }),
        },
        { upsert: true, new: true },
      );
      if (!sameAccount) await clearAnalyticsCache(payload.workspaceId);
    } catch (err) {
      console.error("[google-analytics] saving connection failed:", err instanceof Error ? err.message : err);
      return closePopup(res, "error", "save_failed");
    }

    closePopup(res, "connected");
  }),
);

export default router;

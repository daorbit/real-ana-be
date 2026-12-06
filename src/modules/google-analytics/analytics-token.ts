import { AnalyticsConnection } from "./models/AnalyticsConnection.js";
import { GoogleApiError } from "../../infra/http-client/google-oauth.js";
import { refreshAnalyticsToken } from "../../infra/http-client/google-analytics.js";
import { decryptSecret, encryptSecret, readStoredSecret } from "../../shared/utils/crypto-box.js";
import { isProductionDeployment } from "../../shared/utils/deployment.js";

const SIGNED_OUT_MESSAGE =
  "The Google sign-in for Google Analytics has expired. A workspace admin needs to sign in again.";
const UNREADABLE_MESSAGE =
  "The saved Google sign-in for Google Analytics can no longer be read. A workspace admin needs to reconnect it.";

async function markRevoked(connectionId: string, message: string): Promise<void> {
  await AnalyticsConnection.updateOne({ _id: connectionId }, { status: "revoked", statusMessage: message });
}

function isRevoked(err: unknown): boolean {
  return err instanceof GoogleApiError && err.kind === "revoked";
}

export async function usableAnalyticsToken(connectionId: string): Promise<string> {
  const connection = await AnalyticsConnection.findById(connectionId).select("+accessToken +refreshToken expiresAt");
  if (!connection) throw new GoogleApiError("not_found", 404, "connection not found");

  const expiresAt = connection.get("expiresAt") as Date | undefined;
  if (expiresAt instanceof Date && expiresAt.getTime() > Date.now()) {
    const token = decryptSecret(String(connection.get("accessToken") ?? ""));
    if (token) return token;
  }

  const storedRefresh = readStoredSecret(connection.get("refreshToken"));
  if (!storedRefresh.ok && storedRefresh.reason === "missing") {
    await markRevoked(connectionId, SIGNED_OUT_MESSAGE);
    throw new GoogleApiError("revoked", 409, "no refresh token stored");
  }
  if (!storedRefresh.ok) {
    if (isProductionDeployment()) {
      console.error(`[google-analytics] connection ${connectionId} refresh token cannot be decrypted — marking signed out`);
      await markRevoked(connectionId, UNREADABLE_MESSAGE);
      throw new GoogleApiError("revoked", 409, "stored Google credentials cannot be read");
    }
    throw new GoogleApiError("unreadable", 503, "stored Google credentials cannot be read by this server");
  }

  try {
    const tokens = await refreshAnalyticsToken(storedRefresh.value);
    await AnalyticsConnection.updateOne(
      { _id: connectionId },
      {
        accessToken: encryptSecret(tokens.accessToken),
        expiresAt: tokens.expiresAt,
        ...(tokens.refreshToken ? { refreshToken: encryptSecret(tokens.refreshToken) } : {}),
        ...(tokens.scope ? { scope: tokens.scope } : {}),
        status: "active",
        statusMessage: "",
      },
    );
    return tokens.accessToken;
  } catch (err) {
    if (isRevoked(err)) await markRevoked(connectionId, SIGNED_OUT_MESSAGE);
    throw err;
  }
}

export async function withAnalyticsSession<T>(connectionId: string, run: (accessToken: string) => Promise<T>): Promise<T> {
  try {
    return await run(await usableAnalyticsToken(connectionId));
  } catch (err) {
    if (!isRevoked(err)) throw err;
  }

  await AnalyticsConnection.updateOne({ _id: connectionId }, { expiresAt: new Date(0) });
  try {
    return await run(await usableAnalyticsToken(connectionId));
  } catch (err) {
    if (isRevoked(err)) await markRevoked(connectionId, SIGNED_OUT_MESSAGE);
    throw err;
  }
}

export function explainAnalyticsError(err: unknown): string {
  if (!(err instanceof GoogleApiError)) return "Google Analytics data could not be loaded. Please try again.";

  switch (err.kind) {
    case "revoked":
      return "Google access was revoked. Reconnect Google Analytics to continue.";
    case "quota":
      return "Google Analytics' request limit was reached. Try again in a little while.";
    case "not_enabled":
      return "The Google Analytics APIs are not enabled for this deployment's Google project.";
    case "forbidden":
      return "The connected Google account no longer has access to this Google Analytics property.";
    case "not_found":
      return "That Google Analytics property is no longer available.";
    case "unavailable":
      return "Google is temporarily unavailable. Please try again shortly.";
    case "unreadable":
      return "This server can't read the saved Google sign-in because its encryption key differs. Reconnect Google Analytics here.";
    default:
      return "Google Analytics data could not be loaded. Please try again.";
  }
}

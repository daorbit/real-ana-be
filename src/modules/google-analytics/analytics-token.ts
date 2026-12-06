import { GoogleApiError } from "../../infra/http-client/google-oauth.js";
import { ANALYTICS_READONLY_SCOPE, analyticsToken } from "../../infra/http-client/google-analytics.js";
import { forgetServiceAccountToken, serviceAccountEmail } from "../../infra/http-client/google-service-account.js";

function isRevoked(err: unknown): boolean {
  return err instanceof GoogleApiError && err.kind === "revoked";
}

export async function withAnalyticsSession<T>(run: (accessToken: string) => Promise<T>): Promise<T> {
  try {
    return await run(await analyticsToken());
  } catch (err) {
    if (!isRevoked(err)) throw err;
  }
  forgetServiceAccountToken(ANALYTICS_READONLY_SCOPE);
  return run(await analyticsToken());
}

export function explainAnalyticsError(err: unknown): string {
  if (!(err instanceof GoogleApiError)) return "Google Analytics data could not be loaded. Please try again.";

  switch (err.kind) {
    case "quota":
      return "Google Analytics' request limit was reached. Try again in a little while.";
    case "not_enabled":
      return "The Google Analytics APIs are not enabled for this deployment's Google project.";
    case "not_configured":
      return "Google Analytics is not set up on this server yet.";
    case "forbidden":
    case "revoked":
      return `Quantalog can't read this GA4 property. Add ${serviceAccountEmail() || "the Quantalog email"} as a Viewer in GA4 Property access management.`;
    case "not_found":
      return "That GA4 property doesn't exist, or Quantalog hasn't been given access to it yet.";
    case "unavailable":
      return "Google is temporarily unavailable. Please try again shortly.";
    default:
      return "Google Analytics data could not be loaded. Please try again.";
  }
}

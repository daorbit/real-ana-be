import { AnalyticsConnection } from "./models/AnalyticsConnection.js";
import { clearAnalyticsCache } from "./analytics-cache.js";
import { withAnalyticsSession } from "./analytics-token.js";
import type { AnalyticsPropertyRef } from "./analytics-reports.service.js";
import { Site } from "../analytics/models/Site.js";
import { getAnalyticsPropertyDetails } from "../../infra/http-client/google-analytics.js";
import {
  missingServiceAccountConfig,
  serviceAccountEmail,
} from "../../infra/http-client/google-service-account.js";
import { sameSiteHost } from "../../shared/utils/site-host.js";
import { AppError } from "../../shared/errors/index.js";

const SERVICE_ACCOUNT = { via: "service_account" } as const;

export type AnalyticsStatus = {
  configured: boolean;
  connected: boolean;
  serviceAccountEmail: string;
  connection: {
    googleEmail: string;
    status: string;
    statusMessage: string;
    connectedAt: Date | null;
    propertyId: string;
    propertyName: string;
  } | null;
};

export async function analyticsStatus(workspaceId: string): Promise<AnalyticsStatus> {
  const connection = await AnalyticsConnection.findOne({ workspaceId, ...SERVICE_ACCOUNT })
    .select("googleEmail status statusMessage createdAt propertyId propertyName")
    .lean();

  return {
    configured: missingServiceAccountConfig().length === 0,
    connected: Boolean(connection),
    serviceAccountEmail: serviceAccountEmail(),
    connection: connection
      ? {
          googleEmail: connection.googleEmail ?? "",
          status: connection.status ?? "active",
          statusMessage: connection.statusMessage ?? "",
          connectedAt: (connection as { createdAt?: Date }).createdAt ?? null,
          propertyId: connection.propertyId ?? "",
          propertyName: connection.propertyName ?? "",
        }
      : null,
  };
}

export async function analyticsPropertyRef(workspaceId: string): Promise<AnalyticsPropertyRef | null> {
  const connection = await AnalyticsConnection.findOne({ workspaceId, ...SERVICE_ACCOUNT })
    .select("_id status propertyId propertyName")
    .lean();
  if (!connection || connection.status !== "active" || !connection.propertyId) return null;
  return {
    workspaceId,
    connectionId: String(connection._id),
    propertyId: connection.propertyId,
    propertyName: connection.propertyName ?? "",
  };
}

async function workspaceDomains(workspaceId: string): Promise<string[]> {
  const sites = await Site.find({ workspaceId, platform: { $ne: "app" } }).select("domain").limit(500).lean();
  return sites.map((site) => String(site.domain ?? "")).filter(Boolean);
}

export async function connectAnalyticsProperty(
  workspaceId: string,
  userId: string,
  propertyId: string,
): Promise<{ propertyId: string; propertyName: string }> {
  const [details, domains, claimed] = await Promise.all([
    withAnalyticsSession((accessToken) => getAnalyticsPropertyDetails(accessToken, propertyId)),
    workspaceDomains(workspaceId),
    AnalyticsConnection.exists({ propertyId, ...SERVICE_ACCOUNT, workspaceId: { $ne: workspaceId } }),
  ]);

  if (claimed) throw new AppError(409, "That GA4 property is already connected to another Quantalog workspace.");
  if (!details.webHosts.length) {
    throw new AppError(400, "That GA4 property has no web data stream. Add one for your website in GA4 first.");
  }
  const matches = details.webHosts.some((host) => domains.some((domain) => sameSiteHost(host, domain)));
  if (!matches) {
    throw new AppError(
      403,
      `That GA4 property tracks ${details.webHosts.join(", ")}, which isn't a website in this workspace. Add the website first.`,
    );
  }

  await Promise.all([
    AnalyticsConnection.findOneAndUpdate(
      { workspaceId },
      {
        $set: {
          workspaceId,
          userId,
          ...SERVICE_ACCOUNT,
          googleUserId: "",
          googleEmail: serviceAccountEmail(),
          propertyId: details.propertyId,
          propertyName: details.displayName,
          scope: "",
          status: "active",
          statusMessage: "",
        },
        $unset: { accessToken: 1, refreshToken: 1, expiresAt: 1 },
      },
      { upsert: true },
    ),
    clearAnalyticsCache(workspaceId),
  ]);

  return { propertyId: details.propertyId, propertyName: details.displayName };
}

export async function disconnectGoogleAnalytics(workspaceId: string): Promise<void> {
  await Promise.all([clearAnalyticsCache(workspaceId), AnalyticsConnection.deleteOne({ workspaceId })]);
}

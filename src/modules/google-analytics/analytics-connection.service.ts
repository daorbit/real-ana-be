import { AnalyticsConnection } from "./models/AnalyticsConnection.js";
import { clearAnalyticsCache } from "./analytics-cache.js";
import { withAnalyticsSession } from "./analytics-token.js";
import type { AnalyticsPropertyRef } from "./analytics-reports.service.js";
import {
  listAnalyticsProperties,
  missingAnalyticsConfig,
  type AnalyticsPropertySummary,
} from "../../infra/http-client/google-analytics.js";

export type AnalyticsStatus = {
  configured: boolean;
  connected: boolean;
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
  const connection = await AnalyticsConnection.findOne({ workspaceId })
    .select("googleEmail status statusMessage createdAt propertyId propertyName")
    .lean();

  return {
    configured: missingAnalyticsConfig().length === 0,
    connected: Boolean(connection),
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

export async function connectionIdFor(workspaceId: string): Promise<string | null> {
  const connection = await AnalyticsConnection.findOne({ workspaceId }).select("_id").lean();
  return connection ? String(connection._id) : null;
}

export async function analyticsPropertyRef(workspaceId: string): Promise<AnalyticsPropertyRef | null> {
  const connection = await AnalyticsConnection.findOne({ workspaceId })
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

export function listConnectionProperties(connectionId: string): Promise<AnalyticsPropertySummary[]> {
  return withAnalyticsSession(connectionId, (accessToken) => listAnalyticsProperties(accessToken));
}

export async function chooseAnalyticsProperty(
  workspaceId: string,
  connectionId: string,
  propertyId: string,
): Promise<AnalyticsPropertySummary | null> {
  const properties = await listConnectionProperties(connectionId);
  const match = properties.find((p) => p.propertyId === propertyId);
  if (!match) return null;

  await Promise.all([
    AnalyticsConnection.updateOne(
      { _id: connectionId },
      { propertyId: match.propertyId, propertyName: match.displayName },
    ),
    clearAnalyticsCache(workspaceId),
  ]);
  return match;
}

export async function disconnectGoogleAnalytics(workspaceId: string): Promise<void> {
  await Promise.all([clearAnalyticsCache(workspaceId), AnalyticsConnection.deleteOne({ workspaceId })]);
}

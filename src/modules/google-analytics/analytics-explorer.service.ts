import { batchRunAnalyticsReports, type AnalyticsReportRequest } from "../../infra/http-client/google-analytics.js";
import { cachedAnalytics } from "./analytics-cache.js";
import { withAnalyticsSession } from "./analytics-token.js";
import { metricsFor, ordersByDimension, type AnalyticsReportMetric } from "./analytics-dimensions.js";
import type { AnalyticsPropertyRef } from "./analytics-reports.service.js";
import type { AnalyticsDateRange, AnalyticsWindow } from "./analytics-window.js";

const REPORTS_TTL_MS = 60 * 60 * 1000;
const ROW_LIMIT = 25;
const BATCH_SIZE = 5;

export type AnalyticsReport = {
  dimension: string;
  metrics: readonly AnalyticsReportMetric[];
  rows: Array<{ key: string; values: number[] }>;
};

export type AnalyticsReports = {
  propertyId: string;
  days: number;
  reports: Record<string, AnalyticsReport>;
  fetchedAt: string;
};

function requestFor(dimension: string, range: AnalyticsDateRange): AnalyticsReportRequest {
  const metrics = metricsFor(dimension);
  return {
    dateRanges: [range],
    dimensions: [dimension],
    metrics: [...metrics],
    orderBys: ordersByDimension(dimension)
      ? [{ dimension: { dimensionName: dimension } }]
      : [{ metric: { metricName: metrics[0] }, desc: true }],
    limit: ROW_LIMIT,
  };
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function loadReports(property: AnalyticsPropertyRef, range: AnalyticsWindow, dimensions: string[]): Promise<AnalyticsReports> {
  const groups = chunks(dimensions, BATCH_SIZE);
  const results = await withAnalyticsSession(property.connectionId, (accessToken) =>
    Promise.all(
      groups.map((group) =>
        batchRunAnalyticsReports(
          accessToken,
          property.propertyId,
          group.map((dimension) => requestFor(dimension, range.current)),
        ),
      ),
    ),
  );

  const reports: Record<string, AnalyticsReport> = {};
  groups.forEach((group, g) =>
    group.forEach((dimension, i) => {
      reports[dimension] = {
        dimension,
        metrics: metricsFor(dimension),
        rows: (results[g]?.[i] ?? []).map((row) => ({
          key: row.dimensions[0] || "(not set)",
          values: row.metrics,
        })),
      };
    }),
  );

  return { propertyId: property.propertyId, days: range.days, reports, fetchedAt: new Date().toISOString() };
}

export function getAnalyticsReports(
  property: AnalyticsPropertyRef,
  range: AnalyticsWindow,
  dimensions: string[],
  fresh = false,
): Promise<AnalyticsReports> {
  if (dimensions.length === 0) {
    return Promise.resolve({ propertyId: property.propertyId, days: range.days, reports: {}, fetchedAt: new Date().toISOString() });
  }
  const key = `reports:v2:${property.propertyId}:${range.key}:${dimensions.join(",")}`;
  return cachedAnalytics(property.workspaceId, key, REPORTS_TTL_MS, () => loadReports(property, range, dimensions), fresh);
}

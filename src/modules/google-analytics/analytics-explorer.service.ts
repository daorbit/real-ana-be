import {
  batchRunAnalyticsReports,
  type AnalyticsReportRequest,
  type AnalyticsRow,
} from "../../infra/http-client/google-analytics.js";
import { GoogleApiError } from "../../infra/http-client/google-oauth.js";
import { cachedAnalytics } from "./analytics-cache.js";
import { withAnalyticsSession } from "./analytics-token.js";
import { reportSpecFor } from "./analytics-dimensions.js";
import type { AnalyticsPropertyRef } from "./analytics-reports.service.js";
import type { AnalyticsWindow } from "./analytics-window.js";

const REPORTS_TTL_MS = 60 * 60 * 1000;
const ROW_LIMIT = 25;
const PREVIOUS = "previous";
const BATCH_SIZE = 5;

export type AnalyticsReport = {
  dimension: string;
  metrics: readonly string[];
  rows: Array<{ key: string; values: number[] }>;
};

export type AnalyticsReports = {
  propertyId: string;
  days: number;
  reports: Record<string, AnalyticsReport>;
  fetchedAt: string;
};

function requestFor(key: string, range: AnalyticsWindow): AnalyticsReportRequest {
  const spec = reportSpecFor(key);
  const { dimension, metrics } = spec;
  return {
    dateRanges: spec.compare
      ? [
          { name: "current", ...range.current },
          { name: PREVIOUS, ...range.previous },
        ]
      : [range.current],
    dimensions: [dimension],
    metrics: [...metrics],
    ...(spec.filter ? { dimensionFilter: spec.filter } : {}),
    ...(spec.metricFilter ? { metricFilter: spec.metricFilter } : {}),
    orderBys: spec.orderByDimension
      ? [{ dimension: { dimensionName: dimension } }]
      : [{ metric: { metricName: metrics[0] }, desc: true }],
    limit: spec.compare ? ROW_LIMIT * 2 : ROW_LIMIT,
  };
}

function compareRows(rows: AnalyticsRow[], width: number): AnalyticsReport["rows"] {
  const merged = new Map<string, number[]>();
  for (const row of rows) {
    const key = row.dimensions[0] || "(not set)";
    const values = merged.get(key) ?? new Array<number>(width * 2).fill(0);
    const offset = row.dimensions[1] === PREVIOUS ? width : 0;
    row.metrics.forEach((value, i) => {
      if (i < width) values[offset + i] = value;
    });
    merged.set(key, values);
  }
  return [...merged].map(([key, values]) => ({ key, values })).slice(0, ROW_LIMIT);
}

function reportOf(key: string, rows: AnalyticsRow[]): AnalyticsReport {
  const spec = reportSpecFor(key);
  if (spec.compare) {
    return {
      dimension: spec.dimension,
      metrics: [...spec.metrics, ...spec.metrics.map((m) => `${PREVIOUS}:${m}`)],
      rows: compareRows(rows, spec.metrics.length),
    };
  }
  return {
    dimension: spec.dimension,
    metrics: spec.metrics,
    rows: rows.map((row) => ({ key: row.dimensions[0] || "(not set)", values: row.metrics })),
  };
}

function isBadRequest(err: unknown): boolean {
  return err instanceof GoogleApiError && err.status === 400;
}

async function runBatch(accessToken: string, propertyId: string, requests: AnalyticsReportRequest[]): Promise<AnalyticsRow[][]> {
  try {
    return await batchRunAnalyticsReports(accessToken, propertyId, requests);
  } catch (err) {
    if (!isBadRequest(err) || requests.length < 2) throw err;
    return Promise.all(
      requests.map((request) =>
        batchRunAnalyticsReports(accessToken, propertyId, [request]).then(
          (rows) => rows[0] ?? [],
          (single: unknown) => {
            if (isBadRequest(single)) return [];
            throw single;
          },
        ),
      ),
    );
  }
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function loadReports(property: AnalyticsPropertyRef, range: AnalyticsWindow, dimensions: string[]): Promise<AnalyticsReports> {
  const groups = chunks(dimensions, BATCH_SIZE);
  const results = await withAnalyticsSession((accessToken) =>
    Promise.all(
      groups.map((group) =>
        runBatch(
          accessToken,
          property.propertyId,
          group.map((key) => requestFor(key, range)),
        ),
      ),
    ),
  );

  const reports: Record<string, AnalyticsReport> = {};
  groups.forEach((group, g) =>
    group.forEach((key, i) => {
      reports[key] = reportOf(key, results[g]?.[i] ?? []);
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

import {
  batchRunAnalyticsReports,
  runAnalyticsRealtimeReport,
  type AnalyticsReportRequest,
  type AnalyticsRow,
} from "../../infra/http-client/google-analytics.js";
import { cachedAnalytics } from "./analytics-cache.js";
import { withAnalyticsSession } from "./analytics-token.js";

export const ANALYTICS_RANGES = [7, 30, 90] as const;

const OVERVIEW_TTL_MS = 60 * 60 * 1000;
const REALTIME_TTL_MS = 60 * 1000;
const TOP_ROWS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const TOTAL_METRICS = [
  "activeUsers",
  "newUsers",
  "sessions",
  "screenPageViews",
  "engagementRate",
  "averageSessionDuration",
  "keyEvents",
] as const;

export type AnalyticsPropertyRef = {
  workspaceId: string;
  connectionId: string;
  propertyId: string;
  propertyName: string;
};

export type AnalyticsTotals = {
  users: number;
  newUsers: number;
  sessions: number;
  views: number;
  engagementRate: number;
  avgSessionDuration: number;
  keyEvents: number;
};

export type AnalyticsBucket = { key: string; count: number };

export type AnalyticsOverview = {
  propertyId: string;
  propertyName: string;
  days: number;
  startDate: string;
  endDate: string;
  totals: AnalyticsTotals;
  previous: AnalyticsTotals | null;
  daily: Array<{ date: string; users: number; sessions: number; views: number }>;
  pages: Array<{ key: string; views: number; users: number }>;
  channels: AnalyticsBucket[];
  countries: AnalyticsBucket[];
  devices: AnalyticsBucket[];
  keyEvents: AnalyticsBucket[];
  fetchedAt: string;
};

export type AnalyticsRealtime = {
  propertyId: string;
  activeUsers: number;
  pages: AnalyticsBucket[];
  fetchedAt: string;
};

export function clampAnalyticsDays(value: unknown): number {
  const days = Number(value);
  return (ANALYTICS_RANGES as readonly number[]).includes(days) ? days : 30;
}

function ranges(days: number) {
  return {
    current: { name: "current", startDate: `${days}daysAgo`, endDate: "yesterday" },
    previous: { name: "previous", startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` },
  };
}

function isoDay(msAgo: number): string {
  return new Date(Date.now() - msAgo).toISOString().slice(0, 10);
}

function totalsOf(row: AnalyticsRow | undefined): AnalyticsTotals {
  const m = row?.metrics ?? [];
  return {
    users: m[0] ?? 0,
    newUsers: m[1] ?? 0,
    sessions: m[2] ?? 0,
    views: m[3] ?? 0,
    engagementRate: m[4] ?? 0,
    avgSessionDuration: m[5] ?? 0,
    keyEvents: m[6] ?? 0,
  };
}

function gaDate(value: string): string {
  return /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : value;
}

function buckets(rows: AnalyticsRow[]): AnalyticsBucket[] {
  return rows
    .map((row) => ({ key: row.dimensions[0] || "(not set)", count: row.metrics[0] ?? 0 }))
    .filter((bucket) => bucket.count > 0);
}

function topBy(dimension: string, metric: string, range: { startDate: string; endDate: string }, extra: string[] = []): AnalyticsReportRequest {
  return {
    dateRanges: [range],
    dimensions: [dimension],
    metrics: [metric, ...extra],
    orderBys: [{ metric: { metricName: metric }, desc: true }],
    limit: TOP_ROWS,
  };
}

async function loadOverview(property: AnalyticsPropertyRef, days: number): Promise<AnalyticsOverview> {
  const { current, previous } = ranges(days);
  const window = { startDate: current.startDate, endDate: current.endDate };

  const [[totals, daily, pages, channels, countries], [devices, keyEvents]] = await withAnalyticsSession(
    property.connectionId,
    (accessToken) =>
      Promise.all([
        batchRunAnalyticsReports(accessToken, property.propertyId, [
          { dateRanges: [current, previous], metrics: [...TOTAL_METRICS] },
          {
            dateRanges: [window],
            dimensions: ["date"],
            metrics: ["activeUsers", "sessions", "screenPageViews"],
            orderBys: [{ dimension: { dimensionName: "date" } }],
            limit: days + 1,
          },
          topBy("pagePath", "screenPageViews", window, ["activeUsers"]),
          topBy("sessionDefaultChannelGroup", "sessions", window),
          topBy("country", "activeUsers", window),
        ]),
        batchRunAnalyticsReports(accessToken, property.propertyId, [
          topBy("deviceCategory", "activeUsers", window),
          topBy("eventName", "keyEvents", window),
        ]),
      ]),
  );

  const byRange = new Map(totals.map((row) => [row.dimensions[0], row]));
  const previousRow = byRange.get("previous");
  const series = daily
    .map((row) => ({
      date: gaDate(row.dimensions[0] ?? ""),
      users: row.metrics[0] ?? 0,
      sessions: row.metrics[1] ?? 0,
      views: row.metrics[2] ?? 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    propertyId: property.propertyId,
    propertyName: property.propertyName,
    days,
    startDate: series[0]?.date ?? isoDay(days * DAY_MS),
    endDate: series[series.length - 1]?.date ?? isoDay(DAY_MS),
    totals: totalsOf(byRange.get("current") ?? totals[0]),
    previous: previousRow ? totalsOf(previousRow) : null,
    daily: series,
    pages: pages.map((row) => ({
      key: row.dimensions[0] || "/",
      views: row.metrics[0] ?? 0,
      users: row.metrics[1] ?? 0,
    })),
    channels: buckets(channels),
    countries: buckets(countries),
    devices: buckets(devices),
    keyEvents: buckets(keyEvents),
    fetchedAt: new Date().toISOString(),
  };
}

export function getAnalyticsOverview(property: AnalyticsPropertyRef, days: number): Promise<AnalyticsOverview> {
  return cachedAnalytics(property.workspaceId, `overview:${property.propertyId}:${days}`, OVERVIEW_TTL_MS, () =>
    loadOverview(property, days),
  );
}

export function getAnalyticsRealtime(property: AnalyticsPropertyRef): Promise<AnalyticsRealtime> {
  return cachedAnalytics(property.workspaceId, `realtime:${property.propertyId}`, REALTIME_TTL_MS, async () => {
    const [total, pages] = await withAnalyticsSession(property.connectionId, (accessToken) =>
      Promise.all([
        runAnalyticsRealtimeReport(accessToken, property.propertyId, { metrics: ["activeUsers"] }),
        runAnalyticsRealtimeReport(accessToken, property.propertyId, {
          dimensions: ["unifiedScreenName"],
          metrics: ["activeUsers"],
          limit: 5,
        }),
      ]),
    );
    return {
      propertyId: property.propertyId,
      activeUsers: total[0]?.metrics[0] ?? 0,
      pages: buckets(pages),
      fetchedAt: new Date().toISOString(),
    };
  });
}

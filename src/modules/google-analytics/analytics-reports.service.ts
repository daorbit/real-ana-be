import {
  batchRunAnalyticsReports,
  runAnalyticsRealtimeReport,
  type AnalyticsReportRequest,
  type AnalyticsRow,
} from "../../infra/http-client/google-analytics.js";
import { cachedAnalytics } from "./analytics-cache.js";
import { withAnalyticsSession } from "./analytics-token.js";
import type { AnalyticsWindow } from "./analytics-window.js";

const OVERVIEW_TTL_MS = 60 * 60 * 1000;
const REALTIME_TTL_MS = 60 * 1000;
const TOP_ROWS = 10;
const REALTIME_ROWS = 25;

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

export type AnalyticsDay = AnalyticsTotals & { date: string };

export type AnalyticsOverview = {
  propertyId: string;
  propertyName: string;
  days: number;
  startDate: string;
  endDate: string;
  totals: AnalyticsTotals;
  previous: AnalyticsTotals | null;
  daily: AnalyticsDay[];
  previousDaily: AnalyticsDay[];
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
  countries: AnalyticsBucket[];
  devices: AnalyticsBucket[];
  fetchedAt: string;
};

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

function dailyRequest(range: { startDate: string; endDate: string }, days: number): AnalyticsReportRequest {
  return {
    dateRanges: [range],
    dimensions: ["date"],
    metrics: [...TOTAL_METRICS],
    orderBys: [{ dimension: { dimensionName: "date" } }],
    limit: days + 1,
  };
}

function seriesOf(rows: AnalyticsRow[]): AnalyticsDay[] {
  return rows
    .map((row) => ({ date: gaDate(row.dimensions[0] ?? ""), ...totalsOf({ dimensions: [], metrics: row.metrics }) }))
    .sort((a, b) => a.date.localeCompare(b.date));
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

async function loadOverview(property: AnalyticsPropertyRef, range: AnalyticsWindow): Promise<AnalyticsOverview> {
  const { days } = range;
  const window = range.current;
  const previousWindow = range.previous;
  const current = { name: "current", ...window };
  const previous = { name: "previous", ...previousWindow };
  const [[totals, daily, pages, channels, countries], [devices, keyEvents, previousDaily]] = await withAnalyticsSession(
    property.connectionId,
    (accessToken) =>
      Promise.all([
        batchRunAnalyticsReports(accessToken, property.propertyId, [
          { dateRanges: [current, previous], metrics: [...TOTAL_METRICS] },
          dailyRequest(window, days),
          topBy("pagePath", "screenPageViews", window, ["activeUsers"]),
          topBy("sessionDefaultChannelGroup", "sessions", window),
          topBy("country", "activeUsers", window),
        ]),
        batchRunAnalyticsReports(accessToken, property.propertyId, [
          topBy("deviceCategory", "activeUsers", window),
          topBy("eventName", "keyEvents", window),
          dailyRequest(previousWindow, days),
        ]),
      ]),
  );

  const byRange = new Map(totals.map((row) => [row.dimensions[0], row]));
  const previousRow = byRange.get("previous");
  const series = seriesOf(daily);

  return {
    propertyId: property.propertyId,
    propertyName: property.propertyName,
    days,
    startDate: series[0]?.date ?? window.startDate,
    endDate: series[series.length - 1]?.date ?? window.endDate,
    totals: totalsOf(byRange.get("current") ?? totals[0]),
    previous: previousRow ? totalsOf(previousRow) : null,
    daily: series,
    previousDaily: seriesOf(previousDaily),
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

export function getAnalyticsOverview(
  property: AnalyticsPropertyRef,
  range: AnalyticsWindow,
  fresh = false,
): Promise<AnalyticsOverview> {
  return cachedAnalytics(
    property.workspaceId,
    `overview:v3:${property.propertyId}:${range.key}`,
    OVERVIEW_TTL_MS,
    () => loadOverview(property, range),
    fresh,
  );
}

export function getAnalyticsRealtime(property: AnalyticsPropertyRef): Promise<AnalyticsRealtime> {
  return cachedAnalytics(property.workspaceId, `realtime:v2:${property.propertyId}`, REALTIME_TTL_MS, async () => {
    const byDimension = (accessToken: string, dimension: string) =>
      runAnalyticsRealtimeReport(accessToken, property.propertyId, {
        dimensions: [dimension],
        metrics: ["activeUsers"],
        limit: REALTIME_ROWS,
      });
    const [total, pages, countries, devices] = await withAnalyticsSession(property.connectionId, (accessToken) =>
      Promise.all([
        runAnalyticsRealtimeReport(accessToken, property.propertyId, { metrics: ["activeUsers"] }),
        byDimension(accessToken, "unifiedScreenName"),
        byDimension(accessToken, "country"),
        byDimension(accessToken, "deviceCategory"),
      ]),
    );
    return {
      propertyId: property.propertyId,
      activeUsers: total[0]?.metrics[0] ?? 0,
      pages: buckets(pages),
      countries: buckets(countries),
      devices: buckets(devices),
      fetchedAt: new Date().toISOString(),
    };
  });
}

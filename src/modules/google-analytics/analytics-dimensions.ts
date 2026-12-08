import type { AnalyticsFilterExpression, AnalyticsMetricFilter } from "../../infra/http-client/google-analytics.js";
import { ANALYTICS_PRESETS } from "./analytics-presets.js";

export const ANALYTICS_REPORT_METRICS = [
  "activeUsers",
  "newUsers",
  "sessions",
  "screenPageViews",
  "engagementRate",
  "averageSessionDuration",
  "eventCount",
  "keyEvents",
] as const;

type DimensionSpec = {
  metrics?: readonly string[];
  orderByDimension?: boolean;
};

export type AnalyticsReportSpec = {
  dimension: string;
  metrics: readonly string[];
  orderByDimension: boolean;
  filter?: AnalyticsFilterExpression;
  metricFilter?: AnalyticsMetricFilter;
  compare: boolean;
};

const EVENT_METRICS = ["eventCount", "activeUsers", "keyEvents"] as const;

export const ANALYTICS_DIMENSIONS: Record<string, DimensionSpec> = {
  sessionDefaultChannelGroup: {},
  sessionSourceMedium: {},
  sessionSource: {},
  sessionCampaignName: {},
  firstUserDefaultChannelGroup: {},
  pagePath: {},
  pageTitle: {},
  landingPage: {},
  hostName: {},
  eventName: { metrics: EVENT_METRICS },
  country: {},
  region: {},
  city: {},
  language: {},
  deviceCategory: {},
  operatingSystem: {},
  browser: {},
  platform: {},
  screenResolution: {},
  newVsReturning: {},
  userAgeBracket: {},
  userGender: {},
  dayOfWeek: { orderByDimension: true },
  hour: { orderByDimension: true },
};

export const MAX_REPORTS_PER_REQUEST = 20;

const has = (map: object, key: string) => Object.prototype.hasOwnProperty.call(map, key);

export function isAnalyticsDimension(value: string): boolean {
  return has(ANALYTICS_DIMENSIONS, value) || has(ANALYTICS_PRESETS, value);
}

export function reportSpecFor(key: string): AnalyticsReportSpec {
  if (has(ANALYTICS_PRESETS, key)) {
    const preset = ANALYTICS_PRESETS[key];
    return {
      dimension: preset.dimension,
      metrics: preset.metrics,
      orderByDimension: false,
      filter: preset.filter,
      metricFilter: preset.metricFilter,
      compare: Boolean(preset.compare),
    };
  }
  const spec = ANALYTICS_DIMENSIONS[key];
  return {
    dimension: key,
    metrics: spec?.metrics ?? ANALYTICS_REPORT_METRICS,
    orderByDimension: Boolean(spec?.orderByDimension),
    compare: false,
  };
}

export function parseAnalyticsDimensions(raw: unknown): string[] {
  const list = String(raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(isAnalyticsDimension);
  return [...new Set(list)].sort().slice(0, MAX_REPORTS_PER_REQUEST);
}

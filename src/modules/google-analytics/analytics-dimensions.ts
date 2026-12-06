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

export type AnalyticsReportMetric = (typeof ANALYTICS_REPORT_METRICS)[number];

type DimensionSpec = {
  metrics?: readonly AnalyticsReportMetric[];
  orderByDimension?: boolean;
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

export function isAnalyticsDimension(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(ANALYTICS_DIMENSIONS, value);
}

export function ordersByDimension(dimension: string): boolean {
  return Boolean(ANALYTICS_DIMENSIONS[dimension]?.orderByDimension);
}

export function metricsFor(dimension: string): readonly AnalyticsReportMetric[] {
  return ANALYTICS_DIMENSIONS[dimension]?.metrics ?? ANALYTICS_REPORT_METRICS;
}

export function parseAnalyticsDimensions(raw: unknown): string[] {
  const list = String(raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(isAnalyticsDimension);
  return [...new Set(list)].sort().slice(0, MAX_REPORTS_PER_REQUEST);
}

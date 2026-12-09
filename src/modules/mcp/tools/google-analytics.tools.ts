import { z } from "zod";
import { getAnalyticsOverview, getAnalyticsRealtime } from "../../google-analytics/analytics-reports.service.js";
import { getAnalyticsReports } from "../../google-analytics/analytics-explorer.service.js";
import { ANALYTICS_DIMENSIONS, isAnalyticsDimension } from "../../google-analytics/analytics-dimensions.js";
import { ANALYTICS_PRESETS } from "../../google-analytics/analytics-presets.js";
import { parseAnalyticsWindow } from "../../google-analytics/analytics-window.js";
import { analyticsProperty, runAnalytics } from "../google-access.js";
import { presentAnalyticsOverview, presentAnalyticsReport } from "../google-presenters.js";
import { MAX_PAGE_SIZE } from "../limits.js";
import type { ToolDef } from "../tool-runner.js";

const DIMENSION_NAMES = [...Object.keys(ANALYTICS_DIMENSIONS), ...Object.keys(ANALYTICS_PRESETS)];

const windowInput = {
  days: z
    .number()
    .int()
    .min(1)
    .max(1100)
    .default(28)
    .describe("Look-back window in days, ending yesterday. Ignored when startDate and endDate are given."),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Start date, YYYY-MM-DD"),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("End date, YYYY-MM-DD"),
};

function windowOf(args: { days: number; startDate?: string; endDate?: string }) {
  return parseAnalyticsWindow({ days: args.days, start: args.startDate, end: args.endDate });
}

export const getGoogleAnalyticsOverviewTool: ToolDef<typeof windowInput> = {
  name: "get_google_analytics_overview",
  title: "Get Google Analytics (GA4) overview",
  description:
    "Reads the workspace's connected Google Analytics 4 property for a date window: users, new users, sessions, views, engagement rate, average session time and key events, the previous period of the same length with percentage change, a daily trend (up to 92 days), and top pages, channels, countries, devices and key events. Use this for questions about GA4 or Google Analytics numbers.",
  scope: "google_analytics:read",
  input: windowInput,
  run: async (ctx, args) => {
    const property = await analyticsProperty(ctx.workspaceId);
    const overview = await runAnalytics(() => getAnalyticsOverview(property, windowOf(args)));
    return presentAnalyticsOverview(overview);
  },
};

const breakdownInput = {
  ...windowInput,
  dimension: z
    .string()
    .refine(isAnalyticsDimension, `Use one of: ${DIMENSION_NAMES.join(", ")}`)
    .describe(
      `What to break the numbers down by. GA4 dimensions: ${Object.keys(ANALYTICS_DIMENSIONS).join(", ")}. Ready-made reports: ${Object.keys(ANALYTICS_PRESETS).join(", ")}.`,
    ),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(10).describe(`Rows to return, at most ${MAX_PAGE_SIZE}`),
};

export const getGoogleAnalyticsBreakdownTool: ToolDef<typeof breakdownInput> = {
  name: "get_google_analytics_breakdown",
  title: "Break down Google Analytics (GA4) data",
  description:
    "Breaks the connected GA4 property's numbers down by one dimension over a date window, for example traffic sources (sessionSourceMedium), campaigns (sessionCampaignName), landing pages, pages, events, countries, cities, devices, browsers or new vs returning users. Rows are sorted by the first metric, highest first.",
  scope: "google_analytics:read",
  input: breakdownInput,
  run: async (ctx, args) => {
    const property = await analyticsProperty(ctx.workspaceId);
    const range = windowOf(args);
    const result = await runAnalytics(() => getAnalyticsReports(property, range, [args.dimension]));
    const report = result.reports[args.dimension];
    return {
      source: "Google Analytics 4",
      property: { id: property.propertyId, name: property.propertyName },
      window: { ...range.current, days: range.days },
      ...(report ? presentAnalyticsReport(report, args.limit) : { rows: [] }),
      fetchedAt: result.fetchedAt,
    };
  },
};

const realtimeInput = {};

export const getGoogleAnalyticsRealtimeTool: ToolDef<typeof realtimeInput> = {
  name: "get_google_analytics_realtime",
  title: "Get Google Analytics (GA4) realtime",
  description:
    "Reads the connected GA4 property's realtime report: users active in the last 30 minutes, with the pages, countries and devices they are on.",
  scope: "google_analytics:read",
  input: realtimeInput,
  run: async (ctx) => {
    const property = await analyticsProperty(ctx.workspaceId);
    const realtime = await runAnalytics(() => getAnalyticsRealtime(property));
    return {
      source: "Google Analytics 4 realtime (last 30 minutes)",
      property: { id: property.propertyId, name: property.propertyName },
      activeUsers: realtime.activeUsers,
      pages: realtime.pages.slice(0, MAX_PAGE_SIZE),
      countries: realtime.countries.slice(0, MAX_PAGE_SIZE),
      devices: realtime.devices,
      fetchedAt: realtime.fetchedAt,
    };
  },
};

import { z } from "zod";
import {
  BREAKDOWN_DIMENSIONS,
  getSearchBreakdownPage,
  getSearchInsights,
  getSearchPerformance,
  PERFORMANCE_RANGES,
  SEARCH_TYPES,
} from "../../seo/search-console.service.js";
import { ensureSearchInsights } from "../../seo/search-entitlements.js";
import { linkedSearchSite, runSearch } from "../google-access.js";
import { presentSearchBreakdown, presentSearchInsights, presentSearchPerformance } from "../google-presenters.js";
import { MAX_PAGE_SIZE, pageArg } from "../limits.js";
import type { ToolDef } from "../tool-runner.js";

const INSIGHT_LIMIT = 10;

const baseInput = {
  siteId: z
    .string()
    .trim()
    .max(64)
    .optional()
    .describe("Site to read (siteId from get_workspace). Defaults to the first site with Search Console linked."),
  days: z
    .number()
    .int()
    .refine((d) => (PERFORMANCE_RANGES as readonly number[]).includes(d), `Use one of ${PERFORMANCE_RANGES.join(", ")}`)
    .default(28)
    .describe(`Look-back window in days: ${PERFORMANCE_RANGES.join(", ")}. Search Console data lags about two days.`),
  searchType: z.enum(SEARCH_TYPES).default("web").describe("Google surface: web, image, video, news, discover or googleNews"),
};

function siteSummary(linked: Awaited<ReturnType<typeof linkedSearchSite>>) {
  return {
    site: { siteId: linked.site.siteId, domain: linked.site.domain, property: linked.site.propertyUrl },
    otherLinkedSites: linked.linkedSites.filter((s) => s.siteId !== linked.site.siteId),
  };
}

export const getSearchConsolePerformanceTool: ToolDef<typeof baseInput> = {
  name: "get_search_console_performance",
  title: "Get Google Search Console performance",
  description:
    "Reads Google Search Console for a site: clicks, impressions, CTR and average position over the window, the previous period of the same length with percentage change, a daily trend (up to 92 days), and the top queries and pages. Use this for questions about Google search traffic, rankings or SEO results.",
  scope: "search_console:read",
  input: baseInput,
  run: async (ctx, args) => {
    const linked = await linkedSearchSite(ctx.workspaceId, args.siteId);
    const performance = await runSearch(linked.ent, args.days, () =>
      getSearchPerformance(linked.site, args.days, args.searchType, linked.ent.pageViews),
    );
    return { ...siteSummary(linked), ...presentSearchPerformance(performance) };
  },
};

const breakdownInput = {
  ...baseInput,
  dimension: z.enum(BREAKDOWN_DIMENSIONS).default("query").describe("Break down by query, page, country, device or searchAppearance"),
  sort: z
    .enum(["clicks", "impressions", "ctr", "position", "change"])
    .default("clicks")
    .describe("Sort by clicks, impressions, ctr, position, or change (clicks vs the previous period)"),
  order: z.enum(["desc", "asc"]).default("desc").describe("Sort direction"),
  contains: z.string().trim().max(200).optional().describe("Only rows whose query, page or value contains this text"),
  page: pageArg,
  limit: z.number().int().min(10).max(MAX_PAGE_SIZE).default(MAX_PAGE_SIZE).describe(`Rows per page, 10 to ${MAX_PAGE_SIZE}`),
};

export const getSearchConsoleBreakdownTool: ToolDef<typeof breakdownInput> = {
  name: "get_search_console_breakdown",
  title: "Break down Google Search Console data",
  description:
    "Lists Search Console rows for a site by query, page, country, device or search appearance, with clicks, impressions, CTR, position and the change from the previous period. Sort by change ascending to find what lost clicks, or filter with contains to look at one topic or page.",
  scope: "search_console:read",
  input: breakdownInput,
  run: async (ctx, args) => {
    const linked = await linkedSearchSite(ctx.workspaceId, args.siteId);
    const breakdown = await runSearch(linked.ent, args.days, () =>
      getSearchBreakdownPage(linked.site, args.dimension, args.days, args.searchType, {
        page: args.page,
        pageSize: args.limit,
        sort: args.sort,
        desc: args.order === "desc",
        q: args.contains ?? "",
        rowLimit: args.dimension === "device" || args.dimension === "searchAppearance" ? null : linked.ent.rowLimit,
        withViews: linked.ent.pageViews,
      }),
    );
    return { ...siteSummary(linked), ...presentSearchBreakdown(breakdown) };
  },
};

export const getSearchConsoleInsightsTool: ToolDef<typeof baseInput> = {
  name: "get_search_console_insights",
  title: "Get Google Search Console insights",
  description:
    "Finds SEO opportunities in Search Console for a site: quick wins (queries ranking just off page one), queries with low CTR, rising and falling queries and pages, new and lost queries, question-style queries and how many queries sit in each position band. Use this when asked what to fix or improve in search.",
  scope: "search_console:read",
  input: baseInput,
  run: async (ctx, args) => {
    const linked = await linkedSearchSite(ctx.workspaceId, args.siteId);
    const insights = await runSearch(linked.ent, args.days, () => {
      ensureSearchInsights(linked.ent);
      return getSearchInsights(linked.site, args.days, args.searchType, linked.ent.insightRows);
    });
    return { ...siteSummary(linked), ...presentSearchInsights(insights, INSIGHT_LIMIT) };
  },
};

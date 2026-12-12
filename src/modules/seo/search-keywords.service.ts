import { SearchConsoleProperty } from "./models/SearchConsoleProperty.js";
import { querySearchAnalytics, searchConsoleToken, type SearchType } from "../../infra/http-client/search-console.js";
import { badRequest } from "../../shared/errors/index.js";
import { cached, hashKey, type SiteRef } from "./search-cache.js";
import { metricsOf, periods, type Metrics } from "./search-console.service.js";
import { typeHasQueries } from "./search-types.js";
import {
  DAILY_WINDOW_DAYS,
  bestPageByQuery,
  competingQueries,
  dateRange,
  exactQueriesRegex,
  mergeTracked,
  regexChunks,
  type CompetingQuery,
  type TrackedQuery,
} from "./search-keywords.js";

const QUERY_PAGE_ROWS = 25000;

export type TrackedKeyword = Metrics & {
  query: string;
  addedAt: string;
  previousPosition: number | null;
  previousClicks: number | null;
  page: string | null;
  daily: Array<{ date: string; position: number | null; clicks: number }>;
};

export type TrackedKeywords = {
  days: number;
  type: SearchType;
  startDate: string;
  endDate: string;
  dailyDays: number;
  keywords: TrackedKeyword[];
  fetchedAt: string;
};

export type CompetingPages = {
  days: number;
  type: SearchType;
  rows: CompetingQuery[];
  total: number;
  limited: boolean;
  fetchedAt: string;
};

function requireQueries(type: SearchType) {
  if (!typeHasQueries(type)) throw badRequest("Google does not report queries for this search type");
}

export async function readTrackedQueries(siteId: string): Promise<TrackedQuery[]> {
  const doc = await SearchConsoleProperty.findOne({ siteId }).select("trackedQueries").lean();
  return (doc?.trackedQueries ?? []).map((item) => ({ query: item.query, addedAt: new Date(item.addedAt) }));
}

export async function saveTrackedQueries(siteId: string, queries: string[]): Promise<TrackedQuery[]> {
  const merged = mergeTracked(await readTrackedQueries(siteId), queries, new Date());
  await SearchConsoleProperty.updateOne({ siteId }, { $set: { trackedQueries: merged } });
  return merged;
}

export async function getTrackedKeywords(site: SiteRef, days: number, type: SearchType): Promise<TrackedKeywords> {
  requireQueries(type);
  const tracked = await readTrackedQueries(site.siteId);
  const range = periods(days);
  const dailyDays = Math.min(days, DAILY_WINDOW_DAYS);
  const dailyStart = periods(dailyDays).current.startDate;
  const empty = {
    days,
    type,
    startDate: range.current.startDate,
    endDate: range.current.endDate,
    dailyDays,
    fetchedAt: new Date().toISOString(),
  };
  if (!tracked.length) return { ...empty, keywords: [] };

  const queries = tracked.map((item) => item.query);
  const key = `keywords:${type}:${days}:${hashKey(`${site.propertyUrl}|${[...queries].sort().join("\n")}`)}`;
  const data = await cached(site, key, async () => {
    const accessToken = await searchConsoleToken();
    const loadChunk = (chunk: string[]) => {
      const filters = [{ dimension: "query" as const, operator: "includingRegex" as const, expression: exactQueriesRegex(chunk) }];
      const base = { type, filters, rowLimit: QUERY_PAGE_ROWS };
      return Promise.all([
        querySearchAnalytics(accessToken, site.propertyUrl, { ...base, ...range.current, dimensions: ["query"] }),
        querySearchAnalytics(accessToken, site.propertyUrl, { ...base, ...range.previous, dimensions: ["query"] }),
        querySearchAnalytics(accessToken, site.propertyUrl, {
          ...base,
          startDate: dailyStart,
          endDate: range.current.endDate,
          dimensions: ["date", "query"],
        }),
        querySearchAnalytics(accessToken, site.propertyUrl, { ...base, ...range.current, dimensions: ["query", "page"] }),
      ]);
    };
    const parts = await Promise.all(regexChunks(queries).map(loadChunk));
    const join = (index: number) => parts.flatMap((part) => part[index]);
    return { current: join(0), previous: join(1), daily: join(2), pages: join(3), fetchedAt: new Date().toISOString() };
  });

  const byQuery = (rows: typeof data.current) => new Map(rows.map((row) => [row.keys[0] ?? "", row]));
  const current = byQuery(data.current);
  const previous = byQuery(data.previous);
  const topPage = bestPageByQuery(data.pages);
  const dailyDates = dateRange(dailyStart, range.current.endDate);
  const dailyByQuery = new Map<string, Map<string, { position: number; clicks: number }>>();
  for (const row of data.daily) {
    const [date = "", query = ""] = row.keys;
    const series = dailyByQuery.get(query) ?? new Map();
    series.set(date, { position: row.position, clicks: row.clicks });
    dailyByQuery.set(query, series);
  }

  return {
    ...empty,
    fetchedAt: data.fetchedAt,
    keywords: tracked.map(({ query, addedAt }) => {
      const now = current.get(query);
      const before = previous.get(query);
      const series = dailyByQuery.get(query);
      return {
        query,
        addedAt: addedAt.toISOString(),
        ...metricsOf(now),
        previousPosition: before ? before.position : null,
        previousClicks: before ? before.clicks : null,
        page: topPage.get(query) ?? null,
        daily: dailyDates.map((date) => {
          const point = series?.get(date);
          return { date, position: point?.position ?? null, clicks: point?.clicks ?? 0 };
        }),
      };
    }),
  };
}

export async function getCompetingPages(
  site: SiteRef,
  days: number,
  type: SearchType,
  limit: number | undefined,
): Promise<CompetingPages> {
  requireQueries(type);
  const range = periods(days);
  const all = await cached(site, `competing:${type}:${days}:${hashKey(site.propertyUrl)}`, async () => {
    const accessToken = await searchConsoleToken();
    const rows = await querySearchAnalytics(accessToken, site.propertyUrl, {
      ...range.current,
      type,
      dimensions: ["query", "page"],
      rowLimit: QUERY_PAGE_ROWS,
    });
    return { rows: competingQueries(rows), fetchedAt: new Date().toISOString() };
  });
  const rows = limit === undefined ? all.rows : all.rows.slice(0, limit);
  return {
    days,
    type,
    rows,
    total: all.rows.length,
    limited: rows.length < all.rows.length,
    fetchedAt: all.fetchedAt,
  };
}

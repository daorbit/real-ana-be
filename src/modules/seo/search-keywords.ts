import type { SearchAnalyticsRow } from "../../infra/http-client/search-console.js";
import { badRequest } from "../../shared/errors/index.js";

export const MAX_KEYWORD_LENGTH = 100;
export const DAILY_WINDOW_DAYS = 90;
const MIN_COMPETING_IMPRESSIONS = 30;
const MIN_PAGE_SHARE = 0.1;
const MAX_COMPETING_POSITION = 30;
const MAX_REGEX_LENGTH = 2000;

export type TrackedQuery = { query: string; addedAt: Date };

export type CompetingPage = { page: string; clicks: number; impressions: number; position: number; share: number };

export type CompetingQuery = { query: string; clicks: number; impressions: number; pages: CompetingPage[] };

export function normalizeKeyword(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_KEYWORD_LENGTH);
}

export function parseKeywordList(value: unknown): string[] {
  if (!Array.isArray(value)) throw badRequest("queries must be a list");
  return [...new Set(value.map(normalizeKeyword).filter(Boolean))];
}

export function mergeTracked(current: TrackedQuery[], next: string[], now: Date): TrackedQuery[] {
  const added = new Map(current.map((item) => [item.query, item.addedAt]));
  return next.map((query) => ({ query, addedAt: added.get(query) ?? now }));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function exactQueriesRegex(queries: string[]): string {
  return `^(?:${queries.map(escapeRegex).join("|")})$`;
}

export function regexChunks(queries: string[]): string[][] {
  const chunks: string[][] = [];
  let chunk: string[] = [];
  let length = 0;
  for (const query of queries) {
    const size = escapeRegex(query).length + 1;
    if (chunk.length && length + size > MAX_REGEX_LENGTH) {
      chunks.push(chunk);
      chunk = [];
      length = 0;
    }
    chunk.push(query);
    length += size;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

export function dateRange(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${endDate}T00:00:00Z`);
  for (let at = Date.parse(`${startDate}T00:00:00Z`); at <= end; at += 86_400_000) {
    out.push(new Date(at).toISOString().slice(0, 10));
  }
  return out;
}

export function bestPageByQuery(rows: SearchAnalyticsRow[]): Map<string, string> {
  const best = new Map<string, SearchAnalyticsRow>();
  for (const row of rows) {
    const query = row.keys[0] ?? "";
    const held = best.get(query);
    if (!held || row.clicks > held.clicks || (row.clicks === held.clicks && row.impressions > held.impressions)) {
      best.set(query, row);
    }
  }
  return new Map([...best].map(([query, row]) => [query, row.keys[1] ?? ""]));
}

export function competingQueries(rows: SearchAnalyticsRow[]): CompetingQuery[] {
  const byQuery = new Map<string, SearchAnalyticsRow[]>();
  for (const row of rows) {
    const query = row.keys[0] ?? "";
    const list = byQuery.get(query);
    if (list) list.push(row);
    else byQuery.set(query, [row]);
  }

  const out: CompetingQuery[] = [];
  for (const [query, list] of byQuery) {
    if (list.length < 2) continue;
    const impressions = list.reduce((sum, row) => sum + row.impressions, 0);
    if (impressions < MIN_COMPETING_IMPRESSIONS) continue;
    const pages = list
      .map((row) => ({
        page: row.keys[1] ?? "",
        clicks: row.clicks,
        impressions: row.impressions,
        position: row.position,
        share: row.impressions / impressions,
      }))
      .filter((page) => page.share >= MIN_PAGE_SHARE && page.position <= MAX_COMPETING_POSITION)
      .sort((a, b) => b.impressions - a.impressions);
    if (pages.length < 2) continue;
    out.push({ query, clicks: list.reduce((sum, row) => sum + row.clicks, 0), impressions, pages });
  }
  return out.sort((a, b) => b.impressions - a.impressions);
}

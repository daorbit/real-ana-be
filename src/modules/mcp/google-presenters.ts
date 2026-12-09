import type { AnalyticsOverview, AnalyticsTotals } from "../google-analytics/analytics-reports.service.js";
import type { AnalyticsReport } from "../google-analytics/analytics-explorer.service.js";
import type { BreakdownPage, SearchInsights, SearchPerformance } from "../seo/search-console.service.js";
import { changePct } from "./presenters.js";

export const MAX_DAILY_POINTS = 92;

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

function gaTotals(t: AnalyticsTotals) {
  return {
    users: t.users,
    newUsers: t.newUsers,
    sessions: t.sessions,
    views: t.views,
    engagementRatePct: round(t.engagementRate * 100, 1),
    avgSessionSeconds: round(t.avgSessionDuration, 0),
    keyEvents: t.keyEvents,
  };
}

export function presentAnalyticsOverview(o: AnalyticsOverview) {
  const daily = o.daily.length <= MAX_DAILY_POINTS;
  return {
    source: "Google Analytics 4",
    property: { id: o.propertyId, name: o.propertyName },
    window: { startDate: o.startDate, endDate: o.endDate, days: o.days },
    totals: gaTotals(o.totals),
    previousPeriod: o.previous ? gaTotals(o.previous) : null,
    changeVsPreviousPct: o.previous
      ? {
          users: changePct(o.totals.users, o.previous.users),
          sessions: changePct(o.totals.sessions, o.previous.sessions),
          views: changePct(o.totals.views, o.previous.views),
          keyEvents: changePct(o.totals.keyEvents, o.previous.keyEvents),
        }
      : null,
    daily: daily ? o.daily.map((d) => ({ date: d.date, users: d.users, sessions: d.sessions, views: d.views, keyEvents: d.keyEvents })) : undefined,
    dailyOmitted: daily ? undefined : `More than ${MAX_DAILY_POINTS} days; ask for a shorter window to get the daily trend.`,
    topPagesByViews: o.pages,
    sessionsByChannel: o.channels,
    usersByCountry: o.countries,
    usersByDevice: o.devices,
    keyEventsByName: o.keyEvents,
    fetchedAt: o.fetchedAt,
  };
}

export function presentAnalyticsReport(report: AnalyticsReport, limit: number) {
  return {
    dimension: report.dimension,
    metrics: report.metrics,
    rows: report.rows.slice(0, limit).map((row) => ({
      [report.dimension]: row.key,
      ...Object.fromEntries(report.metrics.map((metric, i) => [metric, round(row.values[i] ?? 0, 3)])),
    })),
  };
}

type SearchMetrics = { clicks: number; impressions: number; ctr: number; position: number };

function searchMetrics(m: SearchMetrics) {
  return { clicks: m.clicks, impressions: m.impressions, ctrPct: round(m.ctr * 100, 2), avgPosition: round(m.position, 1) };
}

export function presentSearchPerformance(p: SearchPerformance) {
  const daily = p.daily.length <= MAX_DAILY_POINTS;
  return {
    source: "Google Search Console",
    property: p.propertyUrl,
    searchType: p.type,
    window: { startDate: p.startDate, endDate: p.endDate, days: p.days },
    totals: searchMetrics(p.totals),
    previousPeriod: p.previous ? searchMetrics(p.previous) : null,
    changeVsPreviousPct: p.previous
      ? {
          clicks: changePct(p.totals.clicks, p.previous.clicks),
          impressions: changePct(p.totals.impressions, p.previous.impressions),
        }
      : null,
    daily: daily ? p.daily.map((d) => ({ date: d.date, ...searchMetrics(d) })) : undefined,
    dailyOmitted: daily ? undefined : `More than ${MAX_DAILY_POINTS} days; ask for a shorter window to get the daily trend.`,
    topQueries: p.queries.map((q) => ({ query: q.query, ...searchMetrics(q) })),
    topPages: p.pages.map((pg) => ({ page: pg.page, ...searchMetrics(pg), ...(pg.views !== undefined ? { siteViews: pg.views } : {}) })),
    fetchedAt: p.fetchedAt,
  };
}

export function presentSearchBreakdown(b: BreakdownPage) {
  return {
    dimension: b.dimension,
    searchType: b.type,
    window: { startDate: b.startDate, endDate: b.endDate, days: b.days },
    rows: b.rows.map((row) => ({
      [b.dimension]: row.key,
      ...searchMetrics(row),
      previousClicks: row.previousClicks,
      clicksChangePct: row.previousClicks === null ? null : changePct(row.clicks, row.previousClicks),
      previousAvgPosition: row.previousPosition === null ? null : round(row.previousPosition, 1),
      ...(row.views !== undefined ? { siteViews: row.views } : {}),
    })),
    page: b.page,
    pageSize: b.pageSize,
    total: b.total,
    hasMore: b.page * b.pageSize < b.total,
    limitedByPlanTo: b.limitedTo,
    fetchedAt: b.fetchedAt,
  };
}

function insightRows(rows: SearchInsights["quickWins"], limit: number) {
  return rows.slice(0, limit).map((row) => ({
    key: row.key,
    ...searchMetrics(row),
    previousClicks: row.previousClicks,
    previousAvgPosition: row.previousPosition === null ? null : round(row.previousPosition, 1),
    ...(row.missedClicks !== undefined ? { missedClicks: Math.round(row.missedClicks) } : {}),
  }));
}

export function presentSearchInsights(i: SearchInsights, limit: number) {
  return {
    days: i.days,
    searchType: i.type,
    positionBands: i.positionBands,
    quickWins: insightRows(i.quickWins, limit),
    lowCtr: insightRows(i.lowCtr, limit),
    risingQueries: insightRows(i.risingQueries, limit),
    fallingQueries: insightRows(i.fallingQueries, limit),
    risingPages: insightRows(i.risingPages, limit),
    fallingPages: insightRows(i.fallingPages, limit),
    newQueries: insightRows(i.newQueries, limit),
    questionQueries: insightRows(i.questionQueries, limit),
    lostQueries: i.lostQueries.slice(0, limit),
    counts: i.counts,
    limitedByPlan: i.limited,
    fetchedAt: i.fetchedAt,
  };
}

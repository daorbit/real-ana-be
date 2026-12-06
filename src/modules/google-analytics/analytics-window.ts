const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const EARLIEST = "2015-08-14";
const MAX_DAYS = 1100;
const DEFAULT_DAYS = 30;

export type AnalyticsDateRange = { startDate: string; endDate: string };

export type AnalyticsWindow = {
  current: AnalyticsDateRange;
  previous: AnalyticsDateRange;
  days: number;
  key: string;
};

function toUtc(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function validDay(value: unknown): string | null {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return null;
  return Number.isNaN(toUtc(value)) ? null : value;
}

function relativeWindow(days: number): AnalyticsWindow {
  return {
    current: { startDate: `${days}daysAgo`, endDate: "yesterday" },
    previous: { startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` },
    days,
    key: `d${days}`,
  };
}

function explicitWindow(start: string, end: string): AnalyticsWindow | null {
  const startMs = toUtc(start);
  const endMs = toUtc(end);
  const latest = Date.now() + DAY_MS;
  if (start < EARLIEST || startMs > endMs || endMs > latest) return null;
  const days = Math.round((endMs - startMs) / DAY_MS) + 1;
  if (days > MAX_DAYS) return null;
  const previousEnd = startMs - DAY_MS;
  return {
    current: { startDate: start, endDate: end },
    previous: { startDate: fromUtc(previousEnd - (days - 1) * DAY_MS), endDate: fromUtc(previousEnd) },
    days,
    key: `${start}_${end}`,
  };
}

export function parseAnalyticsWindow(query: { start?: unknown; end?: unknown; days?: unknown }): AnalyticsWindow {
  const start = validDay(query.start);
  const end = validDay(query.end);
  const explicit = start && end ? explicitWindow(start, end) : null;
  if (explicit) return explicit;
  const days = Math.round(Number(query.days));
  return relativeWindow(days >= 1 && days <= MAX_DAYS ? days : DEFAULT_DAYS);
}

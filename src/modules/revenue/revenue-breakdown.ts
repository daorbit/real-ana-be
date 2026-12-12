export type RevenueDimension = "channel" | "campaign" | "page";

export interface RevenueSource {
  channel: string;
  campaign: string;
  page: string;
}

export interface RevenueRow {
  name: string;
  leads: number;
  won: number;
  customers: number;
  revenue: number;
}

export const ROW_LIMIT = 50;

export function createBreakdown() {
  const tables: Record<RevenueDimension, Map<string, RevenueRow>> = {
    channel: new Map(),
    campaign: new Map(),
    page: new Map(),
  };

  const rowFor = (dimension: RevenueDimension, name: string) => {
    const table = tables[dimension];
    const row = table.get(name) ?? { name, leads: 0, won: 0, customers: 0, revenue: 0 };
    table.set(name, row);
    return row;
  };

  const add = (source: RevenueSource, delta: Partial<Omit<RevenueRow, "name">>) => {
    const names: [RevenueDimension, string][] = [
      ["channel", source.channel],
      ["campaign", source.campaign],
      ["page", source.page],
    ];
    for (const [dimension, name] of names) {
      if (!name) continue;
      const row = rowFor(dimension, name);
      row.leads += delta.leads ?? 0;
      row.won += delta.won ?? 0;
      row.customers += delta.customers ?? 0;
      row.revenue += delta.revenue ?? 0;
    }
  };

  const list = (dimension: RevenueDimension) =>
    [...tables[dimension].values()]
      .sort((a, b) => b.revenue - a.revenue || b.leads - a.leads)
      .slice(0, ROW_LIMIT);

  return { add, list };
}

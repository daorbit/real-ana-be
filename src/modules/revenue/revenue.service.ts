import { getCachedRates } from "../billing/fx.js";
import { callFormsInternal } from "../../infra/http-client/forms-service.js";
import {
  invoicesConfigured,
  paidRevenueByClient,
  type InvoiceRevenue,
} from "../../infra/http-client/invoice-service.js";
import { createTtlCache } from "../../shared/utils/ttl-cache.js";
import { createBreakdown, type RevenueSource } from "./revenue-breakdown.js";
import { displayCurrency, toDisplayMinor } from "./revenue-fx.js";

export const REVENUE_DAYS = [30, 90, 365] as const;
export type RevenueDays = (typeof REVENUE_DAYS)[number];

const DAY_MS = 86_400_000;
const CACHE_TTL_MS = 10 * 60_000;
const FORMS_TIMEOUT_MS = 15_000;
const MAX_EMAILS = 5_000;

interface FormsRevenueGroup extends RevenueSource {
  leads: number;
  won: number;
  paid: { currency: string; amount: number; count: number }[];
}

interface FormsRevenue {
  groups: FormsRevenueGroup[];
  firstTouch: Record<string, RevenueSource>;
  truncated: boolean;
}

const cache = createTtlCache<Awaited<ReturnType<typeof buildRevenue>>>(CACHE_TTL_MS, 500);

export function revenueDays(value: unknown): RevenueDays {
  const days = Number(value);
  return (REVENUE_DAYS as readonly number[]).includes(days) ? (days as RevenueDays) : 30;
}

const EMPTY_INVOICES: InvoiceRevenue = { homeCurrency: "", rows: [] };

async function buildRevenue(workspaceId: string, days: RevenueDays, invoicingOn: boolean) {
  const until = new Date();
  const since = new Date(until.getTime() - days * DAY_MS);
  const range = { since: since.toISOString(), until: until.toISOString() };

  const invoices = invoicingOn && invoicesConfigured()
    ? await paidRevenueByClient(workspaceId, since, until).catch((e: unknown) => {
        console.error("[revenue] invoice service read failed:", e instanceof Error ? e.message : e);
        return EMPTY_INVOICES;
      })
    : EMPTY_INVOICES;

  const emails = [...new Set(invoices.rows.map((row) => row.email).filter(Boolean))].slice(0, MAX_EMAILS);
  const [forms, rates] = await Promise.all([
    callFormsInternal<FormsRevenue>("POST", workspaceId, "/revenue", FORMS_TIMEOUT_MS, { ...range, emails }),
    getCachedRates(),
  ]);

  const currency = displayCurrency(invoices.homeCurrency);
  const unconverted = new Map<string, number>();
  const convert = (amountMinor: number, from: string) => {
    const value = toDisplayMinor(amountMinor, from, currency, rates);
    if (value === null) unconverted.set(from, (unconverted.get(from) ?? 0) + amountMinor);
    return value ?? 0;
  };

  const breakdown = createBreakdown();
  const totals = { revenue: 0, formPayments: 0, invoices: 0, unattributed: 0, leads: 0, won: 0, customers: 0 };

  for (const group of forms.groups) {
    const revenue = group.paid.reduce((sum, paid) => sum + convert(paid.amount, paid.currency), 0);
    const customers = group.paid.reduce((sum, paid) => sum + paid.count, 0);
    breakdown.add(group, { leads: group.leads, won: group.won, customers, revenue });
    totals.leads += group.leads;
    totals.won += group.won;
    totals.customers += customers;
    totals.formPayments += revenue;
  }

  const invoiceClients = new Set<string>();
  for (const row of invoices.rows) {
    const revenue = convert(Math.round(row.total * 100), row.currency);
    totals.invoices += revenue;
    const source = forms.firstTouch[row.email];
    if (!source) {
      totals.unattributed += revenue;
      continue;
    }
    const isNewClient = !invoiceClients.has(row.email);
    invoiceClients.add(row.email);
    breakdown.add(source, { revenue, customers: isNewClient ? 1 : 0 });
    if (isNewClient) totals.customers += 1;
  }

  totals.revenue = totals.formPayments + totals.invoices;
  const attributed = totals.revenue - totals.unattributed;

  return {
    days,
    ...range,
    currency,
    invoicingOn,
    truncated: forms.truncated,
    totals: {
      ...totals,
      revenuePerLead: totals.leads ? Math.round(attributed / totals.leads) : 0,
    },
    channels: breakdown.list("channel"),
    campaigns: breakdown.list("campaign"),
    pages: breakdown.list("page"),
    unconverted: [...unconverted].map(([code, amount]) => ({ currency: code, amount })),
  };
}

export function workspaceRevenue(workspaceId: string, days: RevenueDays, invoicingOn: boolean) {
  return cache(`${workspaceId}:${days}:${invoicingOn ? 1 : 0}`, () => buildRevenue(workspaceId, days, invoicingOn));
}

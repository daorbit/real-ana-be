import axios from "axios";
import { invoiceServiceSecret } from "../../shared/utils/invoice-workspace-token.js";

const PURGE_TIMEOUT_MS = 25_000;
const READ_TIMEOUT_MS = 10_000;

export interface InvoiceClientRevenue {
  email: string;
  currency: string;
  total: number;
  count: number;
}

export interface InvoiceRevenue {
  homeCurrency: string;
  rows: InvoiceClientRevenue[];
}

function invoicesBase(): string {
  return (process.env.INVOICES_API_BASE ?? "").replace(/\/$/, "");
}

export function invoicesConfigured(): boolean {
  return Boolean(invoicesBase() && invoiceServiceSecret());
}

export async function paidRevenueByClient(workspaceId: string, since: Date, until: Date): Promise<InvoiceRevenue> {
  const { status, data } = await axios.get(
    `${invoicesBase()}/api/internal/workspaces/${encodeURIComponent(workspaceId)}/revenue/clients`,
    {
      params: { since: since.toISOString(), until: until.toISOString() },
      headers: { Authorization: `Bearer ${invoiceServiceSecret()}` },
      timeout: READ_TIMEOUT_MS,
      validateStatus: () => true,
    },
  );
  if (status < 200 || status >= 300) throw new Error(`invoice service answered ${status}`);
  return data as InvoiceRevenue;
}

export async function purgeInvoiceWorkspace(workspaceId: string): Promise<void> {
  const base = invoicesBase();
  const secret = invoiceServiceSecret();
  if (!base || !secret) {
    console.warn("[invoice-service] INVOICES_API_BASE or INVOICE_SERVICE_SECRET is not set, invoice data was not deleted");
    return;
  }

  const { status } = await axios.delete(
    `${base}/api/internal/workspaces/${encodeURIComponent(workspaceId)}`,
    {
      headers: { Authorization: `Bearer ${secret}` },
      timeout: PURGE_TIMEOUT_MS,
      validateStatus: () => true,
    },
  );

  if (status < 200 || status >= 300) {
    throw new Error(`invoice service refused the workspace purge (${status})`);
  }
}

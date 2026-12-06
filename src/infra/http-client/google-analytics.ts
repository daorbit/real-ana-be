import {
  buildGoogleAuthorizeUrl,
  exchangeGoogleCode,
  googleGetJson,
  googlePostJson,
  refreshGoogleToken,
  type GoogleClientConfig,
  type GoogleTokens,
} from "./google-oauth.js";

const ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";
const DATA_API = "https://analyticsdata.googleapis.com/v1beta";

export const ANALYTICS_READONLY_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const ANALYTICS_FULL_SCOPE = "https://www.googleapis.com/auth/analytics";

const REQUESTED_SCOPES = ["openid", "email", ANALYTICS_READONLY_SCOPE].join(" ");

function config(): GoogleClientConfig {
  return {
    clientId: process.env.GOOGLE_GSC_CLIENT_ID ?? "",
    clientSecret: process.env.GOOGLE_GSC_CLIENT_SECRET ?? "",
    redirectUri: analyticsRedirectUri(),
  };
}

export function analyticsRedirectUri(): string {
  return (
    process.env.GOOGLE_GA_REDIRECT_URI ??
    `${process.env.PUBLIC_BASE_URL ?? "http://localhost:4000"}/api/auth/google-analytics/callback`
  );
}

export function missingAnalyticsConfig(): string[] {
  const missing: string[] = [];
  if (!process.env.GOOGLE_GSC_CLIENT_ID) missing.push("GOOGLE_GSC_CLIENT_ID");
  if (!process.env.GOOGLE_GSC_CLIENT_SECRET) missing.push("GOOGLE_GSC_CLIENT_SECRET");
  return missing;
}

export function buildAnalyticsAuthorizeUrl(state: string): string {
  return buildGoogleAuthorizeUrl(config(), REQUESTED_SCOPES, state);
}

export function exchangeAnalyticsCode(code: string): Promise<GoogleTokens> {
  return exchangeGoogleCode(config(), code);
}

export function refreshAnalyticsToken(refreshToken: string): Promise<GoogleTokens> {
  return refreshGoogleToken(config(), refreshToken);
}

export function hasAnalyticsScope(scope: string): boolean {
  const granted = scope.split(/\s+/);
  return granted.includes(ANALYTICS_READONLY_SCOPE) || granted.includes(ANALYTICS_FULL_SCOPE);
}

export type AnalyticsPropertySummary = {
  propertyId: string;
  displayName: string;
  accountName: string;
};

type RawAccountSummaries = {
  accountSummaries?: Array<{
    displayName?: string;
    propertySummaries?: Array<{ property?: string; displayName?: string }>;
  }>;
  nextPageToken?: string;
};

const MAX_SUMMARY_PAGES = 5;

export async function listAnalyticsProperties(accessToken: string): Promise<AnalyticsPropertySummary[]> {
  const properties: AnalyticsPropertySummary[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < MAX_SUMMARY_PAGES; page++) {
    const data = await googleGetJson<RawAccountSummaries>(`${ADMIN_API}/accountSummaries`, accessToken, {
      pageSize: 200,
      ...(pageToken ? { pageToken } : {}),
    });
    for (const account of data.accountSummaries ?? []) {
      for (const property of account.propertySummaries ?? []) {
        const propertyId = String(property.property ?? "").replace(/^properties\//, "");
        if (!propertyId) continue;
        properties.push({
          propertyId,
          displayName: String(property.displayName ?? propertyId),
          accountName: String(account.displayName ?? ""),
        });
      }
    }
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return properties;
}

export type AnalyticsDateRange = { startDate: string; endDate: string; name?: string };

export type AnalyticsOrderBy =
  | { metric: { metricName: string }; desc?: boolean }
  | { dimension: { dimensionName: string }; desc?: boolean };

export type AnalyticsReportRequest = {
  dateRanges: AnalyticsDateRange[];
  dimensions?: string[];
  metrics: string[];
  orderBys?: AnalyticsOrderBy[];
  limit?: number;
};

export type AnalyticsRow = { dimensions: string[]; metrics: number[] };

type RawReport = {
  rows?: Array<{
    dimensionValues?: Array<{ value?: string }>;
    metricValues?: Array<{ value?: string }>;
  }>;
};

function rowsOf(report: RawReport | undefined): AnalyticsRow[] {
  return (report?.rows ?? []).map((row) => ({
    dimensions: (row.dimensionValues ?? []).map((v) => String(v.value ?? "")),
    metrics: (row.metricValues ?? []).map((v) => Number(v.value ?? 0) || 0),
  }));
}

function toApiRequest(request: AnalyticsReportRequest) {
  return {
    dateRanges: request.dateRanges,
    dimensions: (request.dimensions ?? []).map((name) => ({ name })),
    metrics: request.metrics.map((name) => ({ name })),
    ...(request.orderBys ? { orderBys: request.orderBys } : {}),
    ...(request.limit ? { limit: request.limit } : {}),
    keepEmptyRows: false,
  };
}

export async function batchRunAnalyticsReports(
  accessToken: string,
  propertyId: string,
  requests: AnalyticsReportRequest[],
): Promise<AnalyticsRow[][]> {
  const data = await googlePostJson<{ reports?: RawReport[] }>(
    `${DATA_API}/properties/${encodeURIComponent(propertyId)}:batchRunReports`,
    accessToken,
    { requests: requests.map(toApiRequest) },
  );
  return requests.map((_, i) => rowsOf(data.reports?.[i]));
}

export async function runAnalyticsRealtimeReport(
  accessToken: string,
  propertyId: string,
  request: { dimensions?: string[]; metrics: string[]; limit?: number },
): Promise<AnalyticsRow[]> {
  const data = await googlePostJson<RawReport>(
    `${DATA_API}/properties/${encodeURIComponent(propertyId)}:runRealtimeReport`,
    accessToken,
    {
      dimensions: (request.dimensions ?? []).map((name) => ({ name })),
      metrics: request.metrics.map((name) => ({ name })),
      ...(request.limit ? { limit: request.limit } : {}),
    },
  );
  return rowsOf(data);
}

import { googleGetJson, googlePostJson } from "./google-oauth.js";
import { serviceAccountToken } from "./google-service-account.js";

const ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";
const DATA_API = "https://analyticsdata.googleapis.com/v1beta";

export const ANALYTICS_READONLY_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";

export function analyticsToken(): Promise<string> {
  return serviceAccountToken(ANALYTICS_READONLY_SCOPE);
}

export type AnalyticsPropertyDetails = {
  propertyId: string;
  displayName: string;
  webHosts: string[];
};

function hostOfUri(uri: string): string {
  try {
    return new URL(/^https?:\/\//i.test(uri) ? uri : `https://${uri}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export async function getAnalyticsPropertyDetails(
  accessToken: string,
  propertyId: string,
): Promise<AnalyticsPropertyDetails> {
  const [property, streams] = await Promise.all([
    googleGetJson<{ displayName?: string }>(`${ADMIN_API}/properties/${propertyId}`, accessToken),
    googleGetJson<{ dataStreams?: Array<{ type?: string; webStreamData?: { defaultUri?: string } }> }>(
      `${ADMIN_API}/properties/${propertyId}/dataStreams`,
      accessToken,
      { pageSize: 50 },
    ),
  ]);

  const webHosts = (streams.dataStreams ?? [])
    .map((stream) => hostOfUri(String(stream.webStreamData?.defaultUri ?? "")))
    .filter(Boolean);

  return { propertyId, displayName: String(property.displayName ?? propertyId), webHosts };
}

export type AnalyticsDateRange = { startDate: string; endDate: string; name?: string };

export type AnalyticsOrderBy =
  | { metric: { metricName: string }; desc?: boolean }
  | { dimension: { dimensionName: string }; desc?: boolean };

export type AnalyticsStringFilter = {
  matchType: "EXACT" | "BEGINS_WITH" | "ENDS_WITH" | "CONTAINS";
  value: string;
  caseSensitive?: boolean;
};

export type AnalyticsFilterExpression =
  | { filter: { fieldName: string; stringFilter: AnalyticsStringFilter } }
  | { filter: { fieldName: string; inListFilter: { values: string[] } } }
  | { andGroup: { expressions: AnalyticsFilterExpression[] } }
  | { orGroup: { expressions: AnalyticsFilterExpression[] } }
  | { notExpression: AnalyticsFilterExpression };

export type AnalyticsMetricFilter = {
  filter: {
    fieldName: string;
    numericFilter: {
      operation: "EQUAL" | "LESS_THAN" | "LESS_THAN_OR_EQUAL" | "GREATER_THAN" | "GREATER_THAN_OR_EQUAL";
      value: { doubleValue: number };
    };
  };
};

export type AnalyticsReportRequest = {
  dateRanges: AnalyticsDateRange[];
  dimensions?: string[];
  metrics: string[];
  dimensionFilter?: AnalyticsFilterExpression;
  metricFilter?: AnalyticsMetricFilter;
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
    ...(request.dimensionFilter ? { dimensionFilter: request.dimensionFilter } : {}),
    ...(request.metricFilter ? { metricFilter: request.metricFilter } : {}),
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

import { GoogleApiError } from "../../infra/http-client/google-oauth.js";
import { analyticsPropertyRef } from "../google-analytics/analytics-connection.service.js";
import { explainAnalyticsError } from "../google-analytics/analytics-token.js";
import type { AnalyticsPropertyRef } from "../google-analytics/analytics-reports.service.js";
import { currentPlan } from "../billing/quota.service.js";
import { SearchConsoleConnection } from "../seo/models/SearchConsoleConnection.js";
import { SearchConsoleProperty } from "../seo/models/SearchConsoleProperty.js";
import { explainSearchConsoleError, withGoogleSession, type SiteRef } from "../seo/search-console.service.js";
import { ensureSearchDays, searchEntitlement, SearchPlanDenied, type SearchEntitlement } from "../seo/search-entitlements.js";
import { Site } from "../analytics/models/Site.js";
import { ToolError } from "./errors.js";

const MAX_LINKED_SITES = 50;

export async function analyticsProperty(workspaceId: string): Promise<AnalyticsPropertyRef> {
  const [property, plan] = await Promise.all([analyticsPropertyRef(workspaceId), currentPlan(workspaceId)]);
  if (!property) {
    throw new ToolError("No Google Analytics (GA4) property is connected to this workspace. An admin can connect one in Quantalog under Apps → Google Analytics.");
  }
  if (!plan) throw new ToolError("This workspace has no active plan, so Google Analytics reports are unavailable.");
  return property;
}

export async function runAnalytics<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (err instanceof GoogleApiError) throw new ToolError(explainAnalyticsError(err));
    throw err;
  }
}

export type LinkedSearchSite = {
  site: SiteRef;
  ent: SearchEntitlement;
  linkedSites: Array<{ siteId: string; domain: string; propertyUrl: string }>;
};

export async function linkedSearchSite(workspaceId: string, siteId?: string): Promise<LinkedSearchSite> {
  const [links, connection, ent] = await Promise.all([
    SearchConsoleProperty.find({ workspaceId }).select("siteId propertyUrl").limit(MAX_LINKED_SITES).lean(),
    SearchConsoleConnection.findOne({ workspaceId, via: "service_account" }).select("_id status").lean(),
    searchEntitlement(workspaceId),
  ]);
  if (!connection || connection.status !== "active" || !links.length) {
    throw new ToolError("Google Search Console is not connected to this workspace. An admin can connect it in Quantalog under Apps → Google Search Console.");
  }
  if (!ent) throw new ToolError("This workspace has no active plan, so Search Console data is unavailable.");

  const sites = await Site.find({ workspaceId, siteId: { $in: links.map((l) => String(l.siteId)) } })
    .select("siteId domain")
    .lean();
  const domainOf = new Map(sites.map((s) => [String(s.siteId), String(s.domain ?? "")]));
  const linkedSites = links.map((l) => ({
    siteId: String(l.siteId),
    domain: domainOf.get(String(l.siteId)) ?? "",
    propertyUrl: String(l.propertyUrl),
  }));

  const chosen = siteId ? linkedSites.find((s) => s.siteId === siteId) : linkedSites[0];
  if (!chosen) {
    throw new ToolError(`That site has no Search Console property linked. Linked sites: ${linkedSites.map((s) => `${s.domain} (${s.siteId})`).join(", ")}.`);
  }

  return {
    ent,
    linkedSites,
    site: {
      workspaceId,
      siteId: chosen.siteId,
      connectionId: String(connection._id),
      propertyUrl: chosen.propertyUrl,
      domain: chosen.domain,
    },
  };
}

export async function runSearch<T>(ent: SearchEntitlement, days: number, load: () => Promise<T>): Promise<T> {
  try {
    ensureSearchDays(ent, days);
    return await withGoogleSession(load);
  } catch (err) {
    if (err instanceof SearchPlanDenied) throw new ToolError(err.message);
    if (err instanceof GoogleApiError) throw new ToolError(explainSearchConsoleError(err));
    throw err;
  }
}

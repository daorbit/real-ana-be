import type { AnalyticsFilterExpression, AnalyticsMetricFilter } from "../../infra/http-client/google-analytics.js";

export type AnalyticsPreset = {
  dimension: string;
  metrics: readonly string[];
  filter?: AnalyticsFilterExpression;
  metricFilter?: AnalyticsMetricFilter;
  compare?: boolean;
};

function exact(fieldName: string, value: string): AnalyticsFilterExpression {
  return { filter: { fieldName, stringFilter: { matchType: "EXACT", value } } };
}

function contains(fieldName: string, value: string): AnalyticsFilterExpression {
  return { filter: { fieldName, stringFilter: { matchType: "CONTAINS", value, caseSensitive: false } } };
}

const AD_METRICS = ["advertiserAdCost", "advertiserAdClicks", "advertiserAdImpressions", "keyEvents"] as const;
const VISIT_METRICS = ["sessions", "activeUsers", "engagementRate", "averageSessionDuration", "keyEvents"] as const;
const PAGE_METRICS = ["screenPageViews", "activeUsers", "engagementRate", "userEngagementDuration"] as const;

export const ANALYTICS_PRESETS: Record<string, AnalyticsPreset> = {
  aiReferrals: {
    dimension: "sessionSource",
    metrics: VISIT_METRICS,
    filter: exact("sessionDefaultChannelGroup", "AI Assistant"),
  },
  channelsCompare: {
    dimension: "sessionDefaultChannelGroup",
    metrics: ["sessions", "activeUsers", "keyEvents"],
    compare: true,
  },
  organicPages: {
    dimension: "pagePath",
    metrics: PAGE_METRICS,
    filter: exact("sessionDefaultChannelGroup", "Organic Search"),
  },
  scrollPages: {
    dimension: "pagePath",
    metrics: ["eventCount", "activeUsers"],
    filter: exact("eventName", "scroll"),
  },
  notFoundPages: {
    dimension: "pagePath",
    metrics: ["screenPageViews", "activeUsers"],
    filter: { orGroup: { expressions: [contains("pageTitle", "not found"), contains("pageTitle", "404")] } },
  },
  leadEvents: {
    dimension: "eventName",
    metrics: ["eventCount", "activeUsers", "keyEvents"],
    filter: {
      filter: { fieldName: "eventName", inListFilter: { values: ["generate_lead", "sign_up", "form_submit", "purchase"] } },
    },
  },
  revenueChannels: {
    dimension: "sessionDefaultChannelGroup",
    metrics: ["purchaseRevenue", "transactions", "averagePurchaseRevenue"],
  },
  products: {
    dimension: "itemName",
    metrics: ["itemsViewed", "itemsAddedToCart", "itemsPurchased", "itemRevenue"],
  },
  paidCampaigns: {
    dimension: "sessionCampaignName",
    metrics: ["advertiserAdCost", "totalRevenue", "returnOnAdSpend"],
    filter: exact("sessionMedium", "cpc"),
  },
  adsCampaigns: {
    dimension: "sessionGoogleAdsCampaignName",
    metrics: ["advertiserAdCost", "advertiserAdClicks", "advertiserAdImpressions", "keyEvents", "advertiserAdCostPerKeyEvent", "returnOnAdSpend"],
  },
  adsAdGroups: {
    dimension: "sessionGoogleAdsAdGroupName",
    metrics: AD_METRICS,
  },
  adsKeywords: {
    dimension: "sessionGoogleAdsKeyword",
    metrics: ["advertiserAdCost", "advertiserAdClicks", "advertiserAdImpressions", "advertiserAdCostPerClick"],
  },
  adsWastedQueries: {
    dimension: "sessionGoogleAdsQuery",
    metrics: ["advertiserAdCost", "advertiserAdClicks", "keyEvents"],
    metricFilter: { filter: { fieldName: "keyEvents", numericFilter: { operation: "EQUAL", value: { doubleValue: 0 } } } },
  },
  adsNetworks: {
    dimension: "sessionGoogleAdsAdNetworkType",
    metrics: AD_METRICS,
  },
};

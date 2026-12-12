
export const MAX_SITES_PER_WORKSPACE = 1;

export type RangeKey = "1h" | "24h" | "7d" | "30d" | "custom";

export type CompareModeKey = "previous" | "yoy" | "custom";

export type PlanCatalogEntry = {
  slug: string;
  name: string;
  description: string;
  monthlyAuditQuota: number;
  monthlyCrawlQuota: number;
  monthlyEventQuota: number;
  features: string[];
  sortOrder: number;
  allowedRanges: RangeKey[];
  maxReportSchedules: number;
  maxReportRecipients: number;
  allowedReportFrequencies: Frequency[];
 
  whatsappReports: boolean;
 
  compareModes: CompareModeKey[];
 
  maxScheduledPosts: number;
 
  repeatingPosts: boolean;
 
  maxForms: number;

  monthlySubmissionQuota: number;

  formNotificationEmails: boolean;
  /** Whether a form may collect file and image uploads, which we then store. */
  formFileUploads: boolean;
  /** How many files a workspace may keep in its media library at once. */
  maxMediaAssets: number;
  /**
   * Whether the workspace may put its own name and logo on forms, payment
   * windows and notification emails — and take ours off. Free workspaces are
   * where the product is seen by people who have never heard of it, so the
   * caption stays there until someone is paying.
   */
  formBranding: boolean;
  searchMaxDays: number;
  searchRowLimit: number | null;
  searchInsights: SearchInsightsAccess;
  searchPageViews: boolean;
  searchTrackedKeywords: number;
  monthlyInspectionQuota: number;
  maxDashboards: number;
  maxEmbeds: number;
  maxGoalTargets: number;
  maxPopups: number;
  maxBioPages: number;
  maxSmartLinks: number;
  bioStatsDays: number;
  maxOpenTasks: number;
  insightWeeks: number;
  insightRefresh: boolean;
  radarHistoryDays: number;
  radarRescan: boolean;
  maxRunningExperiments: number;
  monthlyCampaignEmails: number;
  alertCheckHours: number;
  auditLogDays: number;
};

export type SearchInsightsAccess = "none" | "limited" | "full";

export const SEARCH_INSIGHTS_LIMITED_ROWS = 5;

export type Frequency = "daily" | "weekly" | "monthly";

const ALL_RANGES: RangeKey[] = ["1h", "24h", "7d", "30d", "custom"];

 
const PLAN_CATALOG_INCREMENTAL: PlanCatalogEntry[] = [
  {
    slug: "free",
    name: "Free",
    description: "Real analytics for one small site, free forever.",
    monthlyAuditQuota: 3,
    monthlyCrawlQuota: 1,
    monthlyEventQuota: 10_000,

    features: [
      "7 days of history with period-over-period comparison",
      "Orbit AI: 10 questions / month",
      "1 lead capture form, up to 100 submissions / month",
      "3 scheduled social posts",
      "Monthly report by email",
      "Shareable public dashboard",
      "Google Search visibility: last 7 days, top 10 queries & pages, 3 tracked keywords",
      "1 custom dashboard",
      "2 goal targets",
      "1 website popup",
      "Traffic alerts, checked every 6 hours",
    ],
    sortOrder: 0,

    allowedRanges: ["1h", "24h", "7d"],
    maxReportSchedules: 1,
    maxReportRecipients: 1,
    allowedReportFrequencies: ["monthly"],
    whatsappReports: false,
    compareModes: ["previous"],
    maxScheduledPosts: 3,
    repeatingPosts: false,
    maxForms: 1,
    monthlySubmissionQuota: 100,
    formNotificationEmails: false,
    formFileUploads: false,
    formBranding: false,
    maxMediaAssets: 10,
    searchMaxDays: 7,
    searchRowLimit: 10,
    searchInsights: "none",
    searchPageViews: false,
    searchTrackedKeywords: 3,
    monthlyInspectionQuota: 0,
    maxDashboards: 1,
    maxEmbeds: 0,
    maxGoalTargets: 2,
    maxPopups: 1,
    maxBioPages: 1,
    maxSmartLinks: 3,
    bioStatsDays: 30,
    maxOpenTasks: 50,
    insightWeeks: 4,
    insightRefresh: false,
    radarHistoryDays: 30,
    radarRescan: false,
    maxRunningExperiments: 1,
    monthlyCampaignEmails: 200,
    alertCheckHours: 6,
    auditLogDays: 7,
  },
  {
    slug: "starter",
    name: "Starter",
    description: "For a single site in production.",
    monthlyAuditQuota: 10,
    monthlyCrawlQuota: 10,
    monthlyEventQuota: 250_000,
    features: [
      "Email support",
      "Orbit AI: 300 questions / month with longer conversations",
      "Scheduled reports by email",
      "Custom comparison periods",
      "Scheduled LinkedIn posts, including repeating",
      "Lead capture forms with email notifications",
      "Google Search visibility: 3 months, every query & page, search insights, 25 tracked keywords",
      "100 Google index checks / month",
      "10 custom dashboards & 5 embedded widgets",
      "10 goal targets",
      "5 website popups",
      "3 link-in-bio pages",
      "Hourly traffic, goal and form alerts",
      "Audit log with 30 days of history",
    ],
    sortOrder: 1,
    allowedRanges: ALL_RANGES,
    maxReportSchedules: 5,
    maxReportRecipients: 5,
    allowedReportFrequencies: ["weekly", "monthly"],
    whatsappReports: false,
    compareModes: ["previous", "custom"],
    maxScheduledPosts: 30,
    repeatingPosts: true,
    maxForms: 10,
    monthlySubmissionQuota: 2_000,
    formNotificationEmails: true,
    formFileUploads: true,
    formBranding: false,
    maxMediaAssets: 50,
    searchMaxDays: 90,
    searchRowLimit: null,
    searchInsights: "limited",
    searchPageViews: true,
    searchTrackedKeywords: 25,
    monthlyInspectionQuota: 100,
    maxDashboards: 10,
    maxEmbeds: 5,
    maxGoalTargets: 10,
    maxPopups: 5,
    maxBioPages: 3,
    maxSmartLinks: 25,
    bioStatsDays: 90,
    maxOpenTasks: 500,
    insightWeeks: 12,
    insightRefresh: true,
    radarHistoryDays: 180,
    radarRescan: true,
    maxRunningExperiments: 3,
    monthlyCampaignEmails: 5_000,
    alertCheckHours: 1,
    auditLogDays: 30,
  },
  {
    slug: "pro",
    name: "Pro",
    description: "For teams running SEO across several sites.",
    monthlyAuditQuota: 50,
    monthlyCrawlQuota: 50,
    monthlyEventQuota: 2_000_000,
    features: [
      "Priority support",
      "Orbit AI: 2,000 questions / month, answers from your own data",
      "Competitor tracking",
      "Daily reports + WhatsApp alerts",
      "Year-over-year comparison",
      "500 scheduled social posts at a time",
      "Lead capture forms with file uploads",
      "Google Search visibility: 16 months with full insights, 100 tracked keywords",
      "1,000 Google index checks / month",
      "50 custom dashboards & 100 embedded widgets",
      "30 goal targets",
      "25 website popups",
      "20 link-in-bio pages",
      "Audit log with 1 year of history",
    ],
    sortOrder: 2,
    allowedRanges: ALL_RANGES,
    maxReportSchedules: 20,
    maxReportRecipients: 20,
    allowedReportFrequencies: ["daily", "weekly", "monthly"],
    whatsappReports: true,
    compareModes: ["previous", "yoy", "custom"],
    maxScheduledPosts: 500,
    repeatingPosts: true,
    maxForms: 50,
    monthlySubmissionQuota: 25_000,
    formNotificationEmails: true,
    formFileUploads: true,
    formBranding: true,
    maxMediaAssets: 500,
    searchMaxDays: 480,
    searchRowLimit: null,
    searchInsights: "full",
    searchPageViews: true,
    searchTrackedKeywords: 100,
    monthlyInspectionQuota: 1000,
    maxDashboards: 50,
    maxEmbeds: 100,
    maxGoalTargets: 30,
    maxPopups: 25,
    maxBioPages: 20,
    maxSmartLinks: 200,
    bioStatsDays: 365,
    maxOpenTasks: 5_000,
    insightWeeks: 52,
    insightRefresh: true,
    radarHistoryDays: 365,
    radarRescan: true,
    maxRunningExperiments: 10,
    monthlyCampaignEmails: 25_000,
    alertCheckHours: 1,
    auditLogDays: 365,
  },
];

/**
 * Features a higher tier replaces rather than adds to, keyed by the feature
 * that supersedes them. Without this, Pro would advertise both "Email support"
 * and "Priority support".
 */
const SUPERSEDES: Record<string, string[]> = {
  "Priority support": ["Email support"],
  "Orbit AI: 300 questions / month with longer conversations": ["Orbit AI: 10 questions / month"],
  "Orbit AI: 2,000 questions / month, answers from your own data": [
    "Orbit AI: 300 questions / month with longer conversations",
    "Orbit AI: 10 questions / month",
  ],
  "Scheduled reports by email": ["Monthly report by email"],
  "Daily reports + WhatsApp alerts": ["Scheduled reports by email", "Monthly report by email"],
  "Year-over-year comparison": [
    "Custom comparison periods",
    "7 days of history with period-over-period comparison",
  ],
  "Custom comparison periods": ["7 days of history with period-over-period comparison"],
  "500 scheduled social posts at a time": ["Scheduled LinkedIn posts, including repeating", "3 scheduled social posts"],
  "Scheduled LinkedIn posts, including repeating": ["3 scheduled social posts"],
  "Lead capture forms with email notifications": ["1 lead capture form, up to 100 submissions / month"],
  "Lead capture forms with file uploads": ["Lead capture forms with email notifications"],
  "Google Search visibility: 3 months, every query & page, search insights, 25 tracked keywords": [
    "Google Search visibility: last 7 days, top 10 queries & pages, 3 tracked keywords",
  ],
  "Google Search visibility: 16 months with full insights, 100 tracked keywords": [
    "Google Search visibility: 3 months, every query & page, search insights, 25 tracked keywords",
    "Google Search visibility: last 7 days, top 10 queries & pages, 3 tracked keywords",
  ],
  "1,000 Google index checks / month": ["100 Google index checks / month"],
  "10 custom dashboards & 5 embedded widgets": ["1 custom dashboard"],
  "50 custom dashboards & 100 embedded widgets": ["10 custom dashboards & 5 embedded widgets", "1 custom dashboard"],
  "10 goal targets": ["2 goal targets"],
  "30 goal targets": ["10 goal targets", "2 goal targets"],
  "5 website popups": ["1 website popup"],
  "25 website popups": ["5 website popups", "1 website popup"],
  "20 link-in-bio pages": ["3 link-in-bio pages"],
  "Hourly traffic, goal and form alerts": ["Traffic alerts, checked every 6 hours"],
  "Audit log with 1 year of history": ["Audit log with 30 days of history"],
};

 
export const PLAN_CATALOG: PlanCatalogEntry[] = (() => {
  const ordered = PLAN_CATALOG_INCREMENTAL.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  let inherited: string[] = [];

  return ordered.map((entry) => {
    const replaced = new Set(entry.features.flatMap((f) => SUPERSEDES[f] ?? []));
    const features = [
      ...inherited.filter((f) => !replaced.has(f)),
      ...entry.features.filter((f) => !inherited.includes(f)),
    ];
    inherited = features;
    return { ...entry, features };
  });
})();

export function getPlanCatalogEntry(slug: string): PlanCatalogEntry | undefined {
  return PLAN_CATALOG.find((p) => p.slug === slug);
}

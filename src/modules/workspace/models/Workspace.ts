import mongoose, { Schema } from "mongoose";
import { placedSchema } from "./placed.js";
import { navPrefsSchema } from "./navPrefs.js";

const workspaceSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
    /**
     * Undefined means "never customised" — the client falls back to its own
     * defaults. An empty array is a real choice (the user removed every widget)
     * and must survive a reload, so the two cannot be collapsed into one.
     */
    homeLayout: { type: [placedSchema], default: undefined },

    /**
     * Appearance settings (mode, accent, background, radius, density, etc).
     * Mirrors the FE's ThemePrefs shape exactly, kept as Mixed rather than a
     * strict subschema so a new Appearance option ships without a migration
     * here — the FE remains the source of truth for what the keys mean and
     * their defaults, this is just storage. Undefined means "never set from
     * this workspace"; the client falls back to localStorage, then its own
     * built-in defaults, same as homeLayout above.
     *
     * Workspace-level rather than per-user: appearance is a property of the
     * dashboard everyone on the team looks at, not a personal account
     * preference — a teammate opening the same workspace on another device
     * should see the same theme, not their own.
     */
    themePrefs: { type: Schema.Types.Mixed, default: undefined },

    navPrefs: { type: navPrefsSchema, default: undefined },

    setup: {
      useCases: { type: [String], default: undefined },
      done: { type: [String], default: undefined },
      dismissedAt: { type: Date, default: undefined },
    },

    apps: {
      compare: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
      },
      goals: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
      },
      notes: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      reviews: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      links: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      media: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
      },
      alerts: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      popups: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      publicDashboard: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      seoReports: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
      },
      bio: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      funnels: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      invoicing: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      tasks: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
        seq: { type: Number, default: 0 },
        bucketsSeeded: { type: Boolean, default: false },
      },
      insights: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
        nextRunAt: { type: Date, default: null },
      },
      experiments: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      campaigns: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        paidAt: { type: Date },
      },
      growthRadar: {
        enabled: { type: Boolean, default: false },
        enabledAt: { type: Date },
        nextScanAt: { type: Date, default: null },
      },
    },

    /**
     * Public share link.
     *
     * `shareToken` is the entire credential for an unauthenticated read-only
     * view, so it is a long random string rather than anything derived from
     * the workspace id — a guessable token would expose a customer's traffic
     * to anyone who could enumerate ids.
     *
     * Sparse, because most workspaces never share: a non-sparse unique index
     * would collide on the second null.
     */
    /**
     * No `default`. A sparse unique index only skips documents where the field
     * is *absent* — an explicit `null` is an indexed value, so defaulting to
     * null made every unshared workspace collide with the first one on insert.
     * Unshared workspaces simply carry no `shareToken` field at all.
     */
    shareToken: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    /**
     * Kept separate from the token so turning sharing off does not throw the
     * token away — the owner can re-enable the same link. Regenerating is the
     * deliberate act that invalidates old links.
     */
    shareEnabled: { type: Boolean, default: false },
    seoSharePanels: { type: Schema.Types.Mixed, default: undefined },
    /**
     * How many times the public link has been opened, and when it was last
     * seen. Counted server-side on the share route rather than by the tracker
     * — the people opening a shared dashboard are not the customer's visitors,
     * and mixing them into site analytics would corrupt the real numbers.
     */
    shareViews: { type: Number, default: 0 },
    shareLastViewedAt: { type: Date, default: null },
    /**
     * Which panels the public dashboard shows.
     *
     * Owner-controlled rather than fixed, because the panels differ in how
     * sensitive they are: headline counts are harmless, but page paths can
     * expose internal URLs (/admin/invoices/acme-corp) that the person sharing
     * a traffic summary never intended to publish.
     */
    sharePanels: {
      totals: { type: Boolean, default: true },
      trend: { type: Boolean, default: true },
      pages: { type: Boolean, default: true },
      sources: { type: Boolean, default: true },
      countries: { type: Boolean, default: true },
      devices: { type: Boolean, default: true },

      // Added after launch. These default to false: a workspace that was
      // already sharing must not start publishing new data because we shipped
      // a release. The owner opts in.
      browsers: { type: Boolean, default: false },
      operatingSystems: { type: Boolean, default: false },
      entryPages: { type: Boolean, default: false },
      exitPages: { type: Boolean, default: false },
      languages: { type: Boolean, default: false },
      channels: { type: Boolean, default: false },
      engagement: { type: Boolean, default: false },
      visitorSplit: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

workspaceSchema.index({ "apps.insights.nextRunAt": 1 }, { sparse: true });
workspaceSchema.index({ "apps.growthRadar.nextScanAt": 1 }, { sparse: true });

export const Workspace = mongoose.model("Workspace", workspaceSchema);

import { Router, Response } from "express";
import { GoogleApiError } from "../../infra/http-client/google-oauth.js";
import {
  analyticsPropertyRef,
  analyticsStatus,
  chooseAnalyticsProperty,
  connectionIdFor,
  disconnectGoogleAnalytics,
  listConnectionProperties,
} from "../../modules/google-analytics/analytics-connection.service.js";
import {
  getAnalyticsOverview,
  getAnalyticsRealtime,
  type AnalyticsPropertyRef,
} from "../../modules/google-analytics/analytics-reports.service.js";
import { getAnalyticsReports } from "../../modules/google-analytics/analytics-explorer.service.js";
import { parseAnalyticsDimensions } from "../../modules/google-analytics/analytics-dimensions.js";
import { parseAnalyticsWindow } from "../../modules/google-analytics/analytics-window.js";
import { explainAnalyticsError } from "../../modules/google-analytics/analytics-token.js";
import { currentPlan } from "../../modules/billing/quota.service.js";
import { isDenied, resolveAccess } from "../../modules/workspace/access.service.js";
import { requireAuth, blockDemoWrites, AuthedRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { planLimit } from "../plan-limit.js";

const router = Router();
router.use(requireAuth);
router.use(blockDemoWrites);

const PLAN_LIMIT = { kind: "googleAnalytics", label: "Google Analytics" };

function googleFailure(res: Response, err: unknown) {
  const status = err instanceof GoogleApiError ? err.status : 502;
  return res.status(status).json({
    error: explainAnalyticsError(err),
    kind: err instanceof GoogleApiError ? err.kind : "unknown",
  });
}

router.get(
  "/:wid/google-analytics",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "viewer");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });
    res.json(await analyticsStatus(access.workspace.id));
  }),
);

router.delete(
  "/:wid/google-analytics",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "admin");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });
    await disconnectGoogleAnalytics(access.workspace.id);
    res.json({ disconnected: true });
  }),
);

router.get(
  "/:wid/google-analytics/properties",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "admin");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });

    const connectionId = await connectionIdFor(access.workspace.id);
    if (!connectionId) return res.status(404).json({ error: "Google Analytics is not connected" });

    try {
      res.json({ properties: await listConnectionProperties(connectionId) });
    } catch (err) {
      googleFailure(res, err);
    }
  }),
);

router.put(
  "/:wid/google-analytics/property",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "admin");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });

    const propertyId = String(req.body?.propertyId ?? "").trim().replace(/^properties\//, "");
    if (!/^\d{4,20}$/.test(propertyId)) return res.status(400).json({ error: "Enter a valid GA4 property ID" });

    const connectionId = await connectionIdFor(access.workspace.id);
    if (!connectionId) return res.status(404).json({ error: "Google Analytics is not connected" });

    try {
      const chosen = await chooseAnalyticsProperty(access.workspace.id, connectionId, propertyId);
      if (!chosen) {
        return res.status(403).json({ error: "The connected Google account can't read that GA4 property" });
      }
      res.json({ propertyId: chosen.propertyId, propertyName: chosen.displayName });
    } catch (err) {
      googleFailure(res, err);
    }
  }),
);

function wantsFresh(req: AuthedRequest): boolean {
  return req.query.refresh === "1";
}

function withProperty(load: (property: AnalyticsPropertyRef, req: AuthedRequest) => Promise<unknown>) {
  return asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "viewer");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });
    const workspaceId = access.workspace.id;

    const [property, plan] = await Promise.all([analyticsPropertyRef(workspaceId), currentPlan(workspaceId)]);
    if (!property) return res.status(404).json({ error: "No Google Analytics property is connected" });
    if (!plan) return planLimit(res, "This workspace has no active plan", PLAN_LIMIT, "plan_required");

    try {
      res.json(await load(property, req));
    } catch (err) {
      googleFailure(res, err);
    }
  });
}

router.get(
  "/:wid/google-analytics/overview",
  withProperty((property, req) => getAnalyticsOverview(property, parseAnalyticsWindow(req.query), wantsFresh(req))),
);

router.get(
  "/:wid/google-analytics/reports",
  withProperty((property, req) =>
    getAnalyticsReports(
      property,
      parseAnalyticsWindow(req.query),
      parseAnalyticsDimensions(req.query.dims),
      wantsFresh(req),
    ),
  ),
);

router.get(
  "/:wid/google-analytics/realtime",
  withProperty((property) => getAnalyticsRealtime(property)),
);

export default router;

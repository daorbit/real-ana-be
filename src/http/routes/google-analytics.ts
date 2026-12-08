import { Router, Response } from "express";
import { GoogleApiError } from "../../infra/http-client/google-oauth.js";
import {
  analyticsPropertyRef,
  analyticsStatus,
  connectAnalyticsProperty,
  disconnectGoogleAnalytics,
} from "../../modules/google-analytics/analytics-connection.service.js";
import {
  getAnalyticsOverview,
  getAnalyticsRealtime,
  type AnalyticsPropertyRef,
} from "../../modules/google-analytics/analytics-reports.service.js";
import { getAnalyticsReports } from "../../modules/google-analytics/analytics-explorer.service.js";
import {
  getAnalyticsBoard,
  parseBoardLayout,
  saveAnalyticsBoard,
} from "../../modules/google-analytics/analytics-board.service.js";
import { parseAnalyticsDimensions } from "../../modules/google-analytics/analytics-dimensions.js";
import { parseAnalyticsWindow } from "../../modules/google-analytics/analytics-window.js";
import { explainAnalyticsError } from "../../modules/google-analytics/analytics-token.js";
import { currentPlan } from "../../modules/billing/quota.service.js";
import { isDenied, resolveAccess } from "../../modules/workspace/access.service.js";
import { requireAuth, blockDemoWrites, AuthedRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { planLimit } from "../plan-limit.js";
import { AppError } from "../../shared/errors/index.js";

const router = Router();
router.use(requireAuth);
router.use(blockDemoWrites);

const PLAN_LIMIT = { kind: "googleAnalytics", label: "Google Analytics" };

function googleFailure(res: Response, err: unknown) {
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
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

router.put(
  "/:wid/google-analytics/property",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "admin");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });

    const propertyId = String(req.body?.propertyId ?? "").trim().replace(/^properties\//, "");
    if (!/^\d{4,20}$/.test(propertyId)) return res.status(400).json({ error: "Enter a valid GA4 property ID" });

    if (!(await currentPlan(access.workspace.id))) {
      return planLimit(res, "This workspace has no active plan", PLAN_LIMIT, "plan_required");
    }

    try {
      res.json(await connectAnalyticsProperty(access.workspace.id, String(req.userId), propertyId));
    } catch (err) {
      googleFailure(res, err);
    }
  }),
);

router.get(
  "/:wid/google-analytics/board",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "viewer");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });
    res.json(await getAnalyticsBoard(access.workspace.id));
  }),
);

router.put(
  "/:wid/google-analytics/board",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const access = await resolveAccess(req, "editor");
    if (isDenied(access)) return res.status(access.status).json({ error: access.error });
    const layout = parseBoardLayout(req.body?.layout ?? null);
    res.json(await saveAnalyticsBoard(access.workspace.id, String(req.userId), layout));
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

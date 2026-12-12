import { Router, type Response } from "express";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { requireWorkspace } from "../../modules/workspace/access.service.js";
import { appEnabled } from "../../modules/workspace/apps.service.js";
import { FormsServiceError } from "../../infra/http-client/forms-service.js";
import { revenueDays, workspaceRevenue } from "../../modules/revenue/revenue.service.js";

const router = Router();

router.get(
  "/:wid/revenue",
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const workspace = await requireWorkspace(req, res, "viewer");
    if (!workspace) return;
    try {
      res.json(await workspaceRevenue(String(workspace._id), revenueDays(req.query.days), appEnabled(workspace, "invoicing")));
    } catch (e) {
      if (!(e instanceof FormsServiceError)) throw e;
      res.status(e.status).json({ error: "Lead data could not be loaded. Try again in a moment." });
    }
  }),
);

export default router;

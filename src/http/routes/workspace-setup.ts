import { Router, Response } from "express";
import { requireAuth, blockDemoWrites, AuthedRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { requireWorkspace } from "../../modules/workspace/access.service.js";
import { SetupError, saveUseCases, setDismissed, setStepDone } from "../../modules/workspace/setup.service.js";

const router = Router({ mergeParams: true });
router.use(requireAuth);
router.use(blockDemoWrites);

const send = async (res: Response, run: () => Promise<unknown>) => {
  try {
    res.json(await run());
  } catch (e) {
    if (e instanceof SetupError) return res.status(e.status).json({ error: e.message });
    throw e;
  }
};

router.put(
  "/use-cases",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const ws = await requireWorkspace(req, res, "admin");
    if (!ws) return;
    await send(res, () => saveUseCases(ws, req.body?.useCases));
  }),
);

router.put(
  "/steps/:stepId",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const ws = await requireWorkspace(req, res, "editor");
    if (!ws) return;
    await send(res, () => setStepDone(ws, String(req.params.stepId), Boolean(req.body?.done)));
  }),
);

router.put(
  "/dismissed",
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const ws = await requireWorkspace(req, res, "editor");
    if (!ws) return;
    await send(res, () => setDismissed(ws, Boolean(req.body?.dismissed)));
  }),
);

export default router;

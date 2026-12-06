import { Router, Request, Response } from "express";
import { asyncHandler } from "../middleware/async-handler.js";
import { studioBase } from "../oauth-popup.js";
import { handleGoogleLoginCallback, isGoogleLoginState } from "./google-login.js";

const router = Router();

router.get(
  "/callback",
  asyncHandler(async (req: Request, res: Response) => {
    if (isGoogleLoginState(String(req.query.state ?? ""))) return handleGoogleLoginCallback(req, res);
    res.redirect(`${studioBase()}/app/apps?app=search-console`);
  }),
);

export default router;

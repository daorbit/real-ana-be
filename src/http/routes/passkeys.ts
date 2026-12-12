import { Router, type Request, type Response } from "express";
import { requireAuth, requireUnlocked, blockDemoWrites, signToken, type AuthedRequest } from "../middleware/auth.js";
import { startSession } from "../session-cookie.js";
import { publicUser } from "./auth.js";
import { User } from "../../modules/identity/models/User.js";
import { passkeySite } from "../../modules/identity/passkey-origin.js";
import {
  PasskeyError,
  finishRegistration,
  finishSignIn,
  finishUnlock,
  listPasskeys,
  registrationOptions,
  removePasskey,
  signInOptions,
  unlockOptions,
} from "../../modules/identity/passkeys.service.js";
import { parseUA } from "../../modules/analytics/enrich.js";
import { hasOwnershipFactor, rejectUnconfirmed, sendThrottled } from "../../modules/security/confirm-identity.service.js";
import { claimAttempt, clearAttempts } from "../../modules/security/attempt-lock.service.js";
import { overRateLimit } from "../../modules/security/rate-limit.service.js";
import { hashIp } from "../../shared/utils/ip-hash.js";
import { recordAudit } from "../../modules/audit/audit.service.js";

const router = Router();

const SIGN_IN_PER_IP = 30;
const SIGN_IN_WINDOW_MS = 10 * 60 * 1000;

function siteOr400(req: Request, res: Response) {
  const site = passkeySite(req);
  if (!site) res.status(400).json({ error: "Face ID and fingerprint only work from the Quantalog dashboard" });
  return site;
}

function sendPasskeyError(res: Response, e: unknown): boolean {
  if (!(e instanceof PasskeyError)) return false;
  res.status(e.status).json({ error: e.message });
  return true;
}

function deviceName(req: Request): string {
  const { os, browser } = parseUA(String(req.headers["user-agent"] ?? ""));
  const parts = [browser, os].filter((part) => part && part !== "unknown");
  return parts.length ? parts.join(" on ") : "This device";
}

router.get("/", requireAuth, requireUnlocked, async (req: AuthedRequest, res: Response) => {
  res.json({ passkeys: await listPasskeys(req.userId!) });
});

router.post("/register/options", requireAuth, requireUnlocked, blockDemoWrites, async (req: AuthedRequest, res: Response) => {
  const site = siteOr400(req, res);
  if (!site) return;
  const user = await User.findById(req.userId);
  if (!user) return res.status(404).json({ error: "not found" });
  if (hasOwnershipFactor(user) && (await rejectUnconfirmed(user, req.body ?? {}, res))) return;
  try {
    res.json(await registrationOptions(user, site));
  } catch (e) {
    if (!sendPasskeyError(res, e)) throw e;
  }
});

router.post("/register/verify", requireAuth, requireUnlocked, blockDemoWrites, async (req: AuthedRequest, res: Response) => {
  try {
    await finishRegistration(req.userId!, req.body?.challengeId, req.body?.response, deviceName(req));
    const [passkeys] = await Promise.all([
      listPasskeys(req.userId!),
      recordAudit(req, { action: "account.passkey_added" }),
    ]);
    res.status(201).json({ passkeys });
  } catch (e) {
    if (!sendPasskeyError(res, e)) throw e;
  }
});

router.delete("/:passkeyId", requireAuth, requireUnlocked, blockDemoWrites, async (req: AuthedRequest, res: Response) => {
  try {
    await removePasskey(req.userId!, String(req.params.passkeyId));
    const [passkeys] = await Promise.all([
      listPasskeys(req.userId!),
      recordAudit(req, { action: "account.passkey_removed" }),
    ]);
    res.json({ passkeys });
  } catch (e) {
    if (!sendPasskeyError(res, e)) throw e;
  }
});

router.post("/login/options", async (req: Request, res: Response) => {
  const site = siteOr400(req, res);
  if (!site) return;
  if (await overRateLimit(`passkey-login:${hashIp(req.ip ?? "")}`, SIGN_IN_PER_IP, SIGN_IN_WINDOW_MS)) {
    return res.status(429).json({ error: "too many attempts — try again in a few minutes" });
  }
  res.json(await signInOptions(site));
});

router.post("/login/verify", async (req: Request, res: Response) => {
  try {
    const user = await finishSignIn(req.body?.challengeId, req.body?.response);
    const [token, profile] = await Promise.all([
      signToken(user.id, req),
      publicUser(user),
      recordAudit(req, { action: "account.login", actorId: user.id, meta: { method: "passkey" } }),
    ]);
    res.json({ ...startSession(res, token), user: profile });
  } catch (e) {
    if (!sendPasskeyError(res, e)) throw e;
  }
});

router.post("/unlock/options", requireAuth, async (req: AuthedRequest, res: Response) => {
  const site = siteOr400(req, res);
  if (!site) return;
  try {
    res.json(await unlockOptions(req.userId!, site));
  } catch (e) {
    if (!sendPasskeyError(res, e)) throw e;
  }
});

router.post("/unlock/verify", requireAuth, async (req: AuthedRequest, res: Response) => {
  const throttleKey = `unlock:${req.userId}`;
  const lockedUntil = await claimAttempt(throttleKey);
  if (lockedUntil) return sendThrottled(res, lockedUntil);
  try {
    await finishUnlock(req.userId!, req.body?.challengeId, req.body?.response);
    await clearAttempts(throttleKey);
    res.json({ ok: true });
  } catch (e) {
    if (!sendPasskeyError(res, e)) throw e;
  }
});

export default router;

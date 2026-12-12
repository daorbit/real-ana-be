import type { Request } from "express";
import { isDashboardOrigin } from "../../http/middleware/cors.js";

export type PasskeySite = { origin: string; rpId: string };

export function passkeySite(req: Request): PasskeySite | null {
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !isDashboardOrigin(origin)) return null;
  return { origin, rpId: new URL(origin).hostname };
}

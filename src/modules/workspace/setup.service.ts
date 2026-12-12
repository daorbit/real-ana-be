import { Workspace } from "./models/Workspace.js";
import { appEnabled, setAppEnabled, type WorkspaceApp } from "./apps.service.js";
import { onAppToggled } from "./app-hooks.js";
import { isPaidApp } from "../billing/paid-apps.catalog.js";

export const USE_CASES = ["traffic", "leads", "invoices", "agency"] as const;
export type UseCase = (typeof USE_CASES)[number];

const USE_CASE_APPS: Record<UseCase, WorkspaceApp[]> = {
  traffic: ["goals", "growthRadar"],
  leads: ["growthRadar"],
  invoices: [],
  agency: ["seoReports", "compare"],
};

const STEP_ID = /^[a-z][a-zA-Z]{1,39}$/;
const MAX_DONE = 40;

type WorkspaceDoc = { id: string; get: (path: string) => unknown };

export class SetupError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function parseUseCases(value: unknown): UseCase[] {
  if (!Array.isArray(value)) throw new SetupError(400, "useCases must be a list.");
  const picked = value.filter((v): v is UseCase => (USE_CASES as readonly string[]).includes(v as string));
  if (picked.length !== value.length) throw new SetupError(400, "Unknown use case.");
  return USE_CASES.filter((u) => picked.includes(u));
}

function appsToEnable(ws: WorkspaceDoc, useCases: UseCase[]): WorkspaceApp[] {
  const wanted = new Set(useCases.flatMap((u) => USE_CASE_APPS[u]));
  return [...wanted].filter((app) => !isPaidApp(app) && !appEnabled(ws, app));
}

async function readSetup(workspaceId: string) {
  const doc = await Workspace.findById(workspaceId).select("setup apps").lean();
  return { setup: doc?.setup ?? {}, apps: doc?.apps ?? {} };
}

export async function saveUseCases(ws: WorkspaceDoc, value: unknown) {
  const useCases = parseUseCases(value);
  const enable = appsToEnable(ws, useCases);
  await Promise.all([
    Workspace.updateOne({ _id: ws.id }, { $set: { "setup.useCases": useCases } }),
    ...enable.map(async (app) => {
      await setAppEnabled(ws.id, app, true);
      await onAppToggled(ws.id, app, true);
    }),
  ]);
  return readSetup(ws.id);
}

export async function setStepDone(ws: WorkspaceDoc, stepId: string, done: boolean) {
  if (!STEP_ID.test(stepId)) throw new SetupError(400, "Unknown step.");
  const current = (ws.get("setup.done") as string[] | undefined) ?? [];
  if (done && !current.includes(stepId) && current.length >= MAX_DONE) throw new SetupError(400, "Too many steps.");
  await Workspace.updateOne(
    { _id: ws.id },
    done ? { $addToSet: { "setup.done": stepId } } : { $pull: { "setup.done": stepId } },
  );
  return readSetup(ws.id);
}

export async function setDismissed(ws: WorkspaceDoc, dismissed: boolean) {
  await Workspace.updateOne(
    { _id: ws.id },
    dismissed ? { $set: { "setup.dismissedAt": new Date() } } : { $unset: { "setup.dismissedAt": 1 } },
  );
  return readSetup(ws.id);
}

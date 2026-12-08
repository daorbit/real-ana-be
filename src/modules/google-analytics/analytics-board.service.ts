import { AnalyticsBoard } from "./models/AnalyticsBoard.js";
import { AppError } from "../../shared/errors/index.js";

const MAX_LAYOUT_BYTES = 90_000;
const MAX_PANELS = 60;

export type AnalyticsBoardView = { layout: Record<string, unknown> | null; updatedAt: string | null };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseBoardLayout(value: unknown): Record<string, unknown> | null {
  if (value === null) return null;
  if (!isPlainObject(value) || !isPlainObject(value.grid) || !isPlainObject(value.panels)) {
    throw new AppError(400, "The board layout is not valid");
  }
  if (Object.keys(value.panels).length > MAX_PANELS) {
    throw new AppError(400, `A board holds at most ${MAX_PANELS} widgets`);
  }
  if (JSON.stringify(value).length > MAX_LAYOUT_BYTES) {
    throw new AppError(413, "The board layout is too large");
  }
  return value;
}

export async function getAnalyticsBoard(workspaceId: string): Promise<AnalyticsBoardView> {
  const board = await AnalyticsBoard.findOne({ workspaceId }).select("layout updatedAt").lean();
  return {
    layout: (board?.layout as Record<string, unknown> | null | undefined) ?? null,
    updatedAt: board?.updatedAt ? new Date(board.updatedAt).toISOString() : null,
  };
}

export async function saveAnalyticsBoard(
  workspaceId: string,
  userId: string,
  layout: Record<string, unknown> | null,
): Promise<AnalyticsBoardView> {
  const board = await AnalyticsBoard.findOneAndUpdate(
    { workspaceId },
    { $set: { layout, updatedBy: userId } },
    { upsert: true, new: true, projection: { updatedAt: 1 } },
  ).lean();
  return { layout, updatedAt: board?.updatedAt ? new Date(board.updatedAt).toISOString() : null };
}

export async function deleteAnalyticsBoard(workspaceId: string): Promise<void> {
  await AnalyticsBoard.deleteOne({ workspaceId });
}

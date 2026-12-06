import { AnalyticsCache } from "./models/AnalyticsCache.js";

const MEMORY_ENTRIES = 60;
const REFRESH_MIN_AGE_MS = 60_000;

const memory = new Map<string, { data: unknown; expiresAt: number }>();
const inflight = new Map<string, Promise<unknown>>();

function remember(key: string, data: unknown, expiresAt: number) {
  memory.delete(key);
  memory.set(key, { data, expiresAt });
  while (memory.size > MEMORY_ENTRIES) memory.delete(memory.keys().next().value as string);
}

function usable(expiresAt: number, ttlMs: number, fresh: boolean): boolean {
  const now = Date.now();
  if (expiresAt <= now) return false;
  return !fresh || now - (expiresAt - ttlMs) < REFRESH_MIN_AGE_MS;
}

async function loadCached<T>(
  workspaceId: string,
  key: string,
  load: () => Promise<T>,
  ttlMs: number,
  fresh: boolean,
): Promise<T> {
  const memoryKey = `${workspaceId}|${key}`;
  const hit = await AnalyticsCache.findOne({ workspaceId, key }).select("data expiresAt").lean();
  if (hit && usable(hit.expiresAt.getTime(), ttlMs, fresh)) {
    remember(memoryKey, hit.data, hit.expiresAt.getTime());
    return hit.data as T;
  }

  const data = await load();
  const expiresAt = Date.now() + ttlMs;
  remember(memoryKey, data, expiresAt);
  await AnalyticsCache.updateOne(
    { workspaceId, key },
    { $set: { data, expiresAt: new Date(expiresAt) } },
    { upsert: true },
  );
  return data;
}

export function cachedAnalytics<T>(
  workspaceId: string,
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  fresh = false,
): Promise<T> {
  const memoryKey = `${workspaceId}|${key}`;
  const hot = memory.get(memoryKey);
  if (hot && usable(hot.expiresAt, ttlMs, fresh)) return Promise.resolve(hot.data as T);

  const running = inflight.get(memoryKey);
  if (running) return running as Promise<T>;

  const pending = loadCached(workspaceId, key, load, ttlMs, fresh).finally(() => inflight.delete(memoryKey));
  inflight.set(memoryKey, pending);
  return pending;
}

export async function clearAnalyticsCache(workspaceId: string): Promise<void> {
  for (const key of [...memory.keys()]) if (key.startsWith(`${workspaceId}|`)) memory.delete(key);
  await AnalyticsCache.deleteMany({ workspaceId });
}

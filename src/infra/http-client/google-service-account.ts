import axios from "axios";
import jwt from "jsonwebtoken";
import { GOOGLE_TIMEOUT_MS, GoogleApiError } from "./google-oauth.js";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ASSERTION_TTL_S = 3600;
const EARLY_REFRESH_MS = 5 * 60 * 1000;

type ServiceAccount = { email: string; privateKey: string };
type CachedToken = { token: string; expiresAt: number };

const tokens = new Map<string, CachedToken>();
const pending = new Map<string, Promise<string>>();
let parsed: { raw: string; account: ServiceAccount | null } | null = null;

function decodeJson(raw: string): Record<string, unknown> | null {
  const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "";
  if (parsed?.raw === raw) return parsed.account;

  const json = raw.trim() ? decodeJson(raw.trim()) : null;
  const email = typeof json?.client_email === "string" ? json.client_email : "";
  const privateKey = typeof json?.private_key === "string" ? json.private_key.replace(/\\n/g, "\n") : "";
  const account = email && privateKey ? { email, privateKey } : null;
  if (raw.trim() && !account) console.error("[google-service-account] GOOGLE_SERVICE_ACCOUNT_JSON is not a valid service account key");

  parsed = { raw, account };
  return account;
}

export function serviceAccountEmail(): string {
  return serviceAccount()?.email ?? "";
}

export function missingServiceAccountConfig(): string[] {
  return serviceAccount() ? [] : ["GOOGLE_SERVICE_ACCOUNT_JSON"];
}

async function requestToken(account: ServiceAccount, scope: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    { iss: account.email, scope, aud: TOKEN_URL, iat: now, exp: now + ASSERTION_TTL_S },
    account.privateKey,
    { algorithm: "RS256" },
  );

  try {
    const { data } = await axios.post<{ access_token?: string; expires_in?: number }>(
      TOKEN_URL,
      new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      { headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeout: GOOGLE_TIMEOUT_MS },
    );
    if (!data.access_token) throw new Error("no access token returned");
    tokens.set(scope, {
      token: data.access_token,
      expiresAt: Date.now() + Number(data.expires_in ?? ASSERTION_TTL_S) * 1000 - EARLY_REFRESH_MS,
    });
    return data.access_token;
  } catch (err) {
    const detail = axios.isAxiosError(err)
      ? JSON.stringify(err.response?.data ?? err.message)
      : err instanceof Error
        ? err.message
        : String(err);
    console.error(`[google-service-account] token request failed: ${detail}`);
    if (axios.isAxiosError(err) && (err.response?.status ?? 0) >= 500) {
      throw new GoogleApiError("unavailable", 503, "Google sign-in is unavailable");
    }
    throw new GoogleApiError("not_configured", 503, "service account sign-in failed");
  }
}

export function serviceAccountToken(scope: string): Promise<string> {
  const account = serviceAccount();
  if (!account) return Promise.reject(new GoogleApiError("not_configured", 503, "service account is not configured"));

  const cached = tokens.get(scope);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.token);

  const inFlight = pending.get(scope);
  if (inFlight) return inFlight;

  const request = requestToken(account, scope).finally(() => pending.delete(scope));
  pending.set(scope, request);
  return request;
}

export function forgetServiceAccountToken(scope: string): void {
  tokens.delete(scope);
}

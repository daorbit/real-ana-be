import { SearchConsoleConnection } from "./models/SearchConsoleConnection.js";
import { SearchConsoleProperty } from "./models/SearchConsoleProperty.js";
import { SearchConsoleCache } from "./models/SearchConsoleCache.js";
import {
  listSearchConsoleSites,
  SEARCH_CONSOLE_SCOPE,
  searchConsoleToken,
} from "../../infra/http-client/search-console.js";
import {
  missingServiceAccountConfig,
  serviceAccountEmail,
} from "../../infra/http-client/google-service-account.js";
import { badRequest, conflict, forbidden } from "../../shared/errors/index.js";
import { isUsablePermission, propertyMatchesDomain, withGoogleSession } from "./search-console.service.js";

const SERVICE_ACCOUNT = { via: "service_account" } as const;

export type SearchPropertyOption = { propertyUrl: string; permissionLevel: string; matches: boolean };

export async function searchConsoleStatus(workspaceId: string) {
  const connection = await SearchConsoleConnection.findOne({ workspaceId, ...SERVICE_ACCOUNT })
    .select("googleEmail status statusMessage createdAt")
    .lean();
  const links = connection
    ? await SearchConsoleProperty.find({ workspaceId }).select("siteId propertyUrl").lean()
    : [];

  return {
    configured: missingServiceAccountConfig().length === 0,
    connected: Boolean(connection),
    serviceAccountEmail: serviceAccountEmail(),
    connection: connection
      ? {
          googleEmail: connection.googleEmail ?? "",
          status: connection.status ?? "active",
          statusMessage: connection.statusMessage ?? "",
          connectedAt: (connection as { createdAt?: Date }).createdAt ?? null,
        }
      : null,
    links: links.map((link) => ({ siteId: String(link.siteId), propertyUrl: String(link.propertyUrl) })),
  };
}

export async function activeSearchConnectionId(workspaceId: string): Promise<string | null> {
  const connection = await SearchConsoleConnection.findOne({ workspaceId, ...SERVICE_ACCOUNT, status: "active" })
    .select("_id")
    .lean();
  return connection ? String(connection._id) : null;
}

export async function propertiesForDomain(domain: string): Promise<SearchPropertyOption[]> {
  const sites = await withGoogleSession(async () => listSearchConsoleSites(await searchConsoleToken()));
  return sites
    .filter((site) => isUsablePermission(site.permissionLevel) && propertyMatchesDomain(site.siteUrl, domain))
    .map((site) => ({ propertyUrl: site.siteUrl, permissionLevel: site.permissionLevel, matches: true }))
    .sort((a, b) => a.propertyUrl.localeCompare(b.propertyUrl));
}

async function claimedElsewhere(workspaceId: string, propertyUrl: string): Promise<boolean> {
  const others = await SearchConsoleProperty.find({ propertyUrl, workspaceId: { $ne: workspaceId } })
    .select("workspaceId")
    .limit(20)
    .lean();
  if (!others.length) return false;
  const live = await SearchConsoleConnection.exists({
    workspaceId: { $in: others.map((other) => other.workspaceId) },
    ...SERVICE_ACCOUNT,
  });
  return Boolean(live);
}

export async function linkSearchProperty(input: {
  workspaceId: string;
  userId: string;
  siteId: string;
  domain: string;
  propertyUrl: string;
}): Promise<{ siteId: string; propertyUrl: string }> {
  const { workspaceId, userId, siteId, domain, propertyUrl } = input;
  if (!propertyMatchesDomain(propertyUrl, domain)) throw badRequest(`That property does not cover ${domain}`);

  const [options, claimed, existing] = await Promise.all([
    propertiesForDomain(domain),
    claimedElsewhere(workspaceId, propertyUrl),
    SearchConsoleConnection.findOne({ workspaceId }).select("via").lean(),
  ]);

  if (claimed) throw conflict("That Search Console property is already linked in another Quantalog workspace.");
  const match = options.find((option) => option.propertyUrl === propertyUrl);
  if (!match) {
    throw forbidden(
      `Quantalog can't see that property yet. Add ${serviceAccountEmail()} in Search Console under Users and permissions, then try again.`,
    );
  }

  const fresh = existing?.via !== SERVICE_ACCOUNT.via;
  await Promise.all([
    SearchConsoleConnection.findOneAndUpdate(
      { workspaceId },
      {
        $set: {
          workspaceId,
          userId,
          ...SERVICE_ACCOUNT,
          googleUserId: "",
          googleEmail: serviceAccountEmail(),
          scope: SEARCH_CONSOLE_SCOPE,
          status: "active",
          statusMessage: "",
        },
        $unset: { accessToken: 1, refreshToken: 1, expiresAt: 1 },
      },
      { upsert: true },
    ),
    fresh ? SearchConsoleProperty.deleteMany({ workspaceId, siteId: { $ne: siteId } }) : null,
    SearchConsoleCache.deleteMany(fresh ? { workspaceId } : { siteId }),
    SearchConsoleProperty.findOneAndUpdate(
      { siteId },
      { workspaceId, siteId, propertyUrl: match.propertyUrl, permissionLevel: match.permissionLevel, linkedBy: userId },
      { upsert: true },
    ),
  ]);

  return { siteId, propertyUrl: match.propertyUrl };
}

export async function disconnectSearchConsole(workspaceId: string): Promise<void> {
  await Promise.all([
    SearchConsoleCache.deleteMany({ workspaceId }),
    SearchConsoleProperty.deleteMany({ workspaceId }),
    SearchConsoleConnection.deleteOne({ workspaceId }),
  ]);
}

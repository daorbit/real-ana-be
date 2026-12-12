import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { Types } from "mongoose";
import { User } from "./models/User.js";
import { Passkey } from "./models/Passkey.js";
import { PasskeyChallenge, type PasskeyPurpose } from "./models/PasskeyChallenge.js";
import type { PasskeySite } from "./passkey-origin.js";

const RP_NAME = "Quantalog";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_PASSKEYS = 10;
const NAME_MAX = 60;

export class PasskeyError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "PasskeyError";
  }
}

type UserDoc = InstanceType<typeof User>;

async function saveChallenge(challenge: string, purpose: PasskeyPurpose, site: PasskeySite, userId: string | null) {
  const doc = await PasskeyChallenge.create({
    challenge,
    purpose,
    userId,
    rpId: site.rpId,
    origin: site.origin,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
  return String(doc._id);
}

async function takeChallenge(challengeId: unknown, purpose: PasskeyPurpose, userId: string | null) {
  if (typeof challengeId !== "string" || !Types.ObjectId.isValid(challengeId)) {
    throw new PasskeyError(400, "this request has expired — try again");
  }
  const doc = await PasskeyChallenge.findOneAndDelete({ _id: challengeId, purpose, userId }).lean();
  if (!doc || doc.expiresAt.getTime() < Date.now()) throw new PasskeyError(400, "this request has expired — try again");
  return doc;
}

export async function listPasskeys(userId: string) {
  const rows = await Passkey.find({ userId })
    .select("name createdAt lastUsedAt backedUp")
    .sort({ createdAt: -1 })
    .limit(MAX_PASSKEYS)
    .lean();
  return rows.map((row) => ({
    id: String(row._id),
    name: row.name,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    synced: row.backedUp,
  }));
}

async function syncPasskeyCount(userId: string) {
  const count = await Passkey.countDocuments({ userId });
  await User.updateOne({ _id: userId }, { passkeyCount: count });
}

export async function registrationOptions(user: UserDoc, site: PasskeySite) {
  const existing = await Passkey.find({ userId: user._id, rpId: site.rpId }).select("credentialId transports").lean();
  if (existing.length >= MAX_PASSKEYS) throw new PasskeyError(400, `you can save up to ${MAX_PASSKEYS} devices`);

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: site.rpId,
    userName: user.email,
    userDisplayName: user.name || user.email,
    userID: new Uint8Array(Buffer.from(String(user._id))),
    attestationType: "none",
    excludeCredentials: existing.map((row) => ({ id: row.credentialId, transports: row.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "required", authenticatorAttachment: "platform" },
    preferredAuthenticatorType: "localDevice",
  });
  const challengeId = await saveChallenge(options.challenge, "register", site, String(user._id));
  return { options, challengeId };
}

export async function finishRegistration(userId: string, challengeId: unknown, response: unknown, name: string) {
  const challenge = await takeChallenge(challengeId, "register", userId);
  const verification = await verifyRegistrationResponse({
    response: response as RegistrationResponseJSON,
    expectedChallenge: challenge.challenge,
    expectedOrigin: challenge.origin,
    expectedRPID: challenge.rpId,
    requireUserVerification: true,
  }).catch(() => null);
  if (!verification?.verified) throw new PasskeyError(400, "your device could not be verified");

  const { credential, credentialBackedUp } = verification.registrationInfo;
  await Passkey.create({
    userId,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? [],
    rpId: challenge.rpId,
    name: name.slice(0, NAME_MAX),
    backedUp: credentialBackedUp,
  });
  await syncPasskeyCount(userId);
}

export async function removePasskey(userId: string, passkeyId: string) {
  if (!Types.ObjectId.isValid(passkeyId)) throw new PasskeyError(404, "not found");
  const removed = await Passkey.deleteOne({ _id: passkeyId, userId });
  if (!removed.deletedCount) throw new PasskeyError(404, "not found");
  await syncPasskeyCount(userId);
}

export async function signInOptions(site: PasskeySite) {
  const options = await generateAuthenticationOptions({ rpID: site.rpId, userVerification: "required" });
  const challengeId = await saveChallenge(options.challenge, "login", site, null);
  return { options, challengeId };
}

export async function unlockOptions(userId: string, site: PasskeySite) {
  const keys = await Passkey.find({ userId, rpId: site.rpId }).select("credentialId transports").lean();
  if (!keys.length) throw new PasskeyError(400, "Face ID and fingerprint aren't set up on this account");
  const options = await generateAuthenticationOptions({
    rpID: site.rpId,
    userVerification: "required",
    allowCredentials: keys.map((row) => ({ id: row.credentialId, transports: row.transports })),
  });
  const challengeId = await saveChallenge(options.challenge, "unlock", site, userId);
  return { options, challengeId };
}

async function verifyAssertion(
  challenge: { challenge: string; origin: string; rpId: string },
  response: unknown,
  userId: string | null,
) {
  const assertion = response as AuthenticationResponseJSON;
  if (!assertion || typeof assertion.id !== "string") throw new PasskeyError(400, "your device could not be verified");

  const passkey = await Passkey.findOne({ credentialId: assertion.id, rpId: challenge.rpId });
  if (!passkey || (userId && String(passkey.userId) !== userId)) {
    throw new PasskeyError(401, "this device isn't set up for Face ID or fingerprint");
  }

  const verification = await verifyAuthenticationResponse({
    response: assertion,
    expectedChallenge: challenge.challenge,
    expectedOrigin: challenge.origin,
    expectedRPID: challenge.rpId,
    requireUserVerification: true,
    credential: {
      id: passkey.credentialId,
      publicKey: new Uint8Array(passkey.publicKey),
      counter: passkey.counter,
      transports: passkey.transports,
    },
  }).catch(() => null);
  if (!verification?.verified) throw new PasskeyError(401, "your device could not be verified");

  passkey.counter = verification.authenticationInfo.newCounter;
  passkey.lastUsedAt = new Date();
  await passkey.save();
  return String(passkey.userId);
}

export async function finishSignIn(challengeId: unknown, response: unknown) {
  const challenge = await takeChallenge(challengeId, "login", null);
  const userId = await verifyAssertion(challenge, response, null);
  const user = await User.findById(userId);
  if (!user) throw new PasskeyError(401, "this device isn't set up for Face ID or fingerprint");
  return user;
}

export async function finishUnlock(userId: string, challengeId: unknown, response: unknown) {
  const challenge = await takeChallenge(challengeId, "unlock", userId);
  await verifyAssertion(challenge, response, userId);
  await User.updateOne({ _id: userId }, { lockedAt: null });
}

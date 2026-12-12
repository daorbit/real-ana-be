import mongoose, { Schema } from "mongoose";

export const PASSKEY_PURPOSES = ["register", "login", "unlock"] as const;
export type PasskeyPurpose = (typeof PASSKEY_PURPOSES)[number];

const passkeyChallengeSchema = new Schema({
  challenge: { type: String, required: true },
  purpose: { type: String, enum: PASSKEY_PURPOSES, required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  rpId: { type: String, required: true },
  origin: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const PasskeyChallenge = mongoose.model("PasskeyChallenge", passkeyChallengeSchema);

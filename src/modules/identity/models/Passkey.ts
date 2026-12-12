import mongoose, { Schema, type InferSchemaType } from "mongoose";

const passkeySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    credentialId: { type: String, required: true, unique: true },
    publicKey: { type: Buffer, required: true },
    counter: { type: Number, default: 0 },
    transports: { type: [String], default: [] },
    rpId: { type: String, required: true },
    name: { type: String, default: "" },
    backedUp: { type: Boolean, default: false },
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type PasskeyDoc = InferSchemaType<typeof passkeySchema>;
export const Passkey = mongoose.model("Passkey", passkeySchema);

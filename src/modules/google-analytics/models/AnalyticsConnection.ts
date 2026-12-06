import mongoose, { Schema, InferSchemaType } from "mongoose";
import { CONNECTION_STATUS } from "../../reviews/models/GoogleConnection.js";

const analyticsConnectionSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },

    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },

    googleUserId: { type: String, default: "", trim: true },
    googleEmail: { type: String, trim: true, lowercase: true, default: "" },

    accessToken: { type: String, required: true, select: false },
    refreshToken: { type: String, default: "", select: false },

    expiresAt: { type: Date, required: true },
    scope: { type: String, default: "" },

    propertyId: { type: String, default: "", trim: true },
    propertyName: { type: String, default: "", trim: true },

    status: { type: String, enum: CONNECTION_STATUS, default: "active" },
    statusMessage: { type: String, default: "" },
  },
  { timestamps: true },
);

analyticsConnectionSchema.index({ workspaceId: 1 }, { unique: true });
analyticsConnectionSchema.index({ userId: 1 });

export type AnalyticsConnectionDoc = InferSchemaType<typeof analyticsConnectionSchema>;
export const AnalyticsConnection = mongoose.model("AnalyticsConnection", analyticsConnectionSchema);

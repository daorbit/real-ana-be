import mongoose, { Schema } from "mongoose";

const analyticsCacheSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    key: { type: String, required: true },
    data: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

analyticsCacheSchema.index({ workspaceId: 1, key: 1 }, { unique: true });
analyticsCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AnalyticsCache = mongoose.model("AnalyticsCache", analyticsCacheSchema);

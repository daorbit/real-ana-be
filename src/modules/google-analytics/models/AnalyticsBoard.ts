import mongoose, { Schema, InferSchemaType } from "mongoose";

const analyticsBoardSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    layout: { type: Schema.Types.Mixed, default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, minimize: false },
);

analyticsBoardSchema.index({ workspaceId: 1 }, { unique: true });

export type AnalyticsBoardDoc = InferSchemaType<typeof analyticsBoardSchema>;
export const AnalyticsBoard = mongoose.model("AnalyticsBoard", analyticsBoardSchema);

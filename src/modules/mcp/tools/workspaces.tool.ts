import { accessibleWorkspaces } from "../../workspace/access.service.js";
import type { UserToolDef } from "../tool-runner.js";

const MAX_WORKSPACES = 50;

export const listWorkspacesTool: UserToolDef<{}> = {
  name: "list_workspaces",
  title: "List workspaces",
  description:
    "Lists the Quantalog workspaces this connection can use, with each workspace's id, name and your role. Call this first, then pass workspaceId to the other tools. Ask the user which workspace they mean when it isn't clear.",
  scope: "workspace:read",
  input: {},
  run: async (ctx) => {
    const memberships = await accessibleWorkspaces(ctx.userId);
    const usable = ctx.workspaceId
      ? memberships.filter(({ workspace }) => String(workspace._id) === ctx.workspaceId)
      : memberships;
    return {
      scope: ctx.workspaceId ? "one workspace" : "all your workspaces",
      workspaces: usable.slice(0, MAX_WORKSPACES).map(({ workspace, role }) => ({
        workspaceId: String(workspace._id),
        name: workspace.get("name"),
        yourRole: role,
      })),
      total: usable.length,
    };
  },
};

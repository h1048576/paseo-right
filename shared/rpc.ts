import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Which of the agent's directories to reveal. The daemon resolves the path; a client never sends one. */
export const revealTargetSchema = z.enum(["cwd", "workspace", "project"]);

/** What opens the directory: the system file manager, or an editor installed where the daemon runs. */
export const openAppSchema = z.enum(["files", "cursor", "vscode", "zed", "goland"]);
/** The editors, in the order the menu lists them. */
export const editorAppSchema = openAppSchema.exclude(["files"]);

export const openAppNames: Record<OpenApp, string> = {
  files: "文件资源管理器",
  cursor: "Cursor",
  vscode: "VS Code",
  zed: "Zed",
  goland: "GoLand",
};

export const revealPathRpc = defineRpc({
  name: "paseo-right.reveal-path",
  input: z.object({
    target: revealTargetSchema,
    // The file manager, when left out.
    app: openAppSchema.optional(),
  }).and(z.union([
    z.object({ agentId: z.string().trim().min(1) }),
    z.object({ workspaceId: z.string().trim().min(1) }),
  ])),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), path: z.string() }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

/** The editors found where the daemon runs. The file manager is always there, so it is not listed. */
export const listOpenAppsRpc = defineRpc({
  name: "paseo-right.list-open-apps",
  input: z.object({}),
  output: z.object({ apps: z.array(editorAppSchema) }),
});

export type RevealTarget = z.infer<typeof revealTargetSchema>;
export type OpenApp = z.infer<typeof openAppSchema>;
export type EditorApp = z.infer<typeof editorAppSchema>;

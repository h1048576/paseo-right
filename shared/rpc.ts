import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Which of the agent's directories to reveal. The daemon resolves the path; a client never sends one. */
export const revealTargetSchema = z.enum(["cwd", "workspace", "project"]);

export const revealPathRpc = defineRpc({
  name: "paseo-right.reveal-path",
  input: z.object({ agentId: z.string().trim().min(1), target: revealTargetSchema }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), path: z.string() }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

export type RevealTarget = z.infer<typeof revealTargetSchema>;

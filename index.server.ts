import { stat } from "node:fs/promises";
import path from "node:path";
import type { RpcOutput } from "@getpaseo/plugin";
import { spawnProcess, type PluginHandlerContext, type PluginServerContext } from "@getpaseo/plugin/server";
import { revealPathRpc, type RevealTarget } from "./shared/rpc";

type Paseo = PluginHandlerContext["paseo"];
type RevealResult = RpcOutput<typeof revealPathRpc>;

/** The system file manager of the machine the daemon runs on. */
function fileManager(): { command: string; args: string[] } {
  if (process.platform === "win32") {
    return { command: path.join(process.env.SystemRoot || "C:\\Windows", "explorer.exe"), args: [] };
  }
  return { command: process.platform === "darwin" ? "open" : "xdg-open", args: [] };
}

/** Reads the daemon's own records, so the path that opens is the one the agent really runs in. */
async function resolveDirectory(paseo: Paseo, agentId: string, target: RevealTarget): Promise<string | null> {
  const agent = (await paseo.agents.ref(agentId).refresh())?.agent;
  if (!agent?.cwd) return null;
  if (target === "cwd") return agent.cwd;
  if (!agent.workspaceId) return null;
  const workspace = await paseo.workspaces.ref(agent.workspaceId).refresh();
  if (target === "workspace") return workspace?.workspaceDirectory ?? null;
  return workspace?.projectRootPath || null;
}

function launch(directory: string): Promise<boolean> {
  const { command, args } = fileManager();
  return new Promise((resolve) => {
    // No shell: the path is one argument, whatever it contains.
    const child = spawnProcess(command, [...args, directory], { detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", () => resolve(false));
    child.unref();
    // A missing executable fails on the next tick; a launch that worked reports nothing.
    setImmediate(() => resolve(true));
  });
}

export default function contribute(server: PluginServerContext) {
  server.handle(revealPathRpc, async (input, { paseo }): Promise<RevealResult> => {
    const directory = await resolveDirectory(paseo, input.agentId, input.target).catch(() => null);
    if (!directory) return { ok: false, error: "找不到这个会话的目录" };
    const isDirectory = await stat(directory).then((info) => info.isDirectory(), () => false);
    if (!path.isAbsolute(directory) || !isDirectory) return { ok: false, error: `目录不存在：${directory}` };
    if (!(await launch(directory))) return { ok: false, error: "无法打开文件资源管理器" };
    return { ok: true, path: directory };
  });
  return () => {};
}

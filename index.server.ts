import { stat } from "node:fs/promises";
import path from "node:path";
import type { RpcOutput } from "@getpaseo/plugin";
import { spawnProcess, type PluginHandlerContext, type PluginServerContext } from "@getpaseo/plugin/server";
import {
  editorAppSchema,
  listOpenAppsRpc,
  openAppNames,
  revealPathRpc,
  type EditorApp,
  type OpenApp,
  type RevealTarget,
} from "./shared/rpc";

type Paseo = PluginHandlerContext["paseo"];
type RevealResult = RpcOutput<typeof revealPathRpc>;
type AppList = RpcOutput<typeof listOpenAppsRpc>;

/** A program that opens the directory given as its last argument. */
interface Opener {
  readonly command: string;
  readonly args: readonly string[];
}

/** The system file manager of the machine the daemon runs on. */
function fileManager(): Opener {
  if (process.platform === "win32") {
    return { command: path.join(process.env.SystemRoot || "C:\\Windows", "explorer.exe"), args: [] };
  }
  return { command: process.platform === "darwin" ? "open" : "xdg-open", args: [] };
}

interface EditorInstall {
  /** What it is called on PATH. Windows only takes `<name>.exe`, since a `.cmd` needs a shell. */
  readonly command: string;
  readonly windows: readonly string[];
  /** What `open -a` calls it, when `/Applications` holds it. */
  readonly mac: string;
}

const EDITORS: Record<EditorApp, EditorInstall> = {
  cursor: { command: "cursor", windows: ["%LOCALAPPDATA%\\Programs\\cursor\\Cursor.exe"], mac: "Cursor" },
  vscode: {
    command: "code",
    windows: ["%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\Code.exe", "%ProgramFiles%\\Microsoft VS Code\\Code.exe"],
    mac: "Visual Studio Code",
  },
};

const isFile = (target: string): Promise<boolean> => stat(target).then((info) => info.isFile(), () => false);
const exists = (target: string): Promise<boolean> => stat(target).then(() => true, () => false);

async function onPath(name: string): Promise<string | null> {
  const directories = [...new Set((process.env.PATH ?? "").split(path.delimiter).filter(Boolean))];
  // Bound concurrent filesystem work while preserving PATH precedence.
  for (let i = 0; i < directories.length; i += 8) {
    const batch = directories.slice(i, i + 8).map((directory) => path.join(directory, name));
    const index = (await Promise.all(batch.map(isFile))).indexOf(true);
    if (index >= 0) return batch[index] ?? null;
  }
  return null;
}

async function locate(editor: EditorInstall): Promise<Opener | null> {
  if (process.platform === "darwin" && (await exists(`/Applications/${editor.mac}.app`))) {
    return { command: "open", args: ["-a", editor.mac] };
  }
  if (process.platform === "win32") {
    for (const pattern of editor.windows) {
      const executable = pattern.replace(/%([^%]+)%/g, (_, name: string) => process.env[name] ?? "");
      if (await isFile(executable)) return { command: executable, args: [] };
    }
  }
  const name = process.platform === "win32" ? `${editor.command}.exe` : editor.command;
  const executable = await onPath(name);
  return executable ? { command: executable, args: [] } : null;
}

// What was found is found for good. What was missing is looked for again, in case it is installed later.
const located = new Map<EditorApp, Promise<Opener | null>>();

async function openerFor(app: OpenApp): Promise<Opener | null> {
  if (app === "files") return fileManager();
  const pending = located.get(app);
  if (pending) return pending;
  const found = locate(EDITORS[app]).catch(() => null);
  located.set(app, found);
  const opener = await found;
  if (!opener) located.delete(app);
  return opener;
}

/** Reads the daemon's own records, so the path that opens is the one the agent really runs in. */
async function resolveDirectory(
  paseo: Paseo,
  source: { agentId: string } | { workspaceId: string },
  target: RevealTarget,
): Promise<string | null> {
  let workspaceId: string;
  if ("agentId" in source) {
    const agent = (await paseo.agents.ref(source.agentId).refresh())?.agent;
    if (!agent?.cwd) return null;
    if (target === "cwd") return agent.cwd;
    if (!agent.workspaceId) return null;
    workspaceId = agent.workspaceId;
  } else {
    workspaceId = source.workspaceId;
  }
  const workspace = await paseo.workspaces.ref(workspaceId).refresh();
  return target === "project" ? workspace?.projectRootPath || null : workspace?.workspaceDirectory ?? null;
}

function launch(opener: Opener, directory: string, app: OpenApp): Promise<boolean> {
  return new Promise((resolve) => {
    // Paseo runs its daemon as Node. Electron editors must start in desktop mode.
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    // No shell: the path is one argument, whatever it contains.
    const child = spawnProcess(opener.command, [...opener.args, directory], {
      env,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.once("error", () => resolve(false));
    child.once("spawn", () => {
      child.unref();
      if (app === "files") return resolve(true);
      // A second instance can exit successfully after passing the folder to an existing window.
      const onExit = (code: number | null) => {
        clearTimeout(timer);
        resolve(code === 0);
      };
      const timer = setTimeout(() => {
        child.off("exit", onExit);
        resolve(true);
      }, 400);
      child.once("exit", onExit);
    });
  });
}

export default function contribute(server: PluginServerContext) {
  server.handle(revealPathRpc, async (input, { paseo }): Promise<RevealResult> => {
    const directory = await resolveDirectory(paseo, input, input.target).catch(() => null);
    if (!directory) return { ok: false, error: "找不到这个会话的目录" };
    const isDirectory = await stat(directory).then((info) => info.isDirectory(), () => false);
    if (!path.isAbsolute(directory) || !isDirectory) return { ok: false, error: `目录不存在：${directory}` };
    const app: OpenApp = input.app ?? "files";
    const opener = await openerFor(app);
    if (!opener) return { ok: false, error: `没有找到${openAppNames[app]}` };
    if (!(await launch(opener, directory, app))) return { ok: false, error: `无法用${openAppNames[app]}打开` };
    return { ok: true, path: directory };
  });
  server.handle(listOpenAppsRpc, async (): Promise<AppList> => {
    const found = await Promise.all(
      editorAppSchema.options.map((app) =>
        openerFor(app).then(
          (opener) => opener !== null,
          () => false,
        ),
      ),
    );
    return { apps: editorAppSchema.options.filter((_, index) => found[index] === true) };
  });
  return () => {};
}

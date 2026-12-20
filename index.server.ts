import { readdir, stat } from "node:fs/promises";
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

/** Where to look for an editor. A Windows path may hold `%VAR%`, and `*` for a name it cannot know. */
interface EditorInstall {
  /** What it is called on PATH. Windows only takes `<name>.exe`, since a `.cmd` needs a shell. */
  readonly command: string;
  /** What it is called on PATH on Windows, when that differs. */
  readonly windowsCommand?: string;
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
  zed: { command: "zed", windows: ["%LOCALAPPDATA%\\Programs\\Zed\\Zed.exe", "%ProgramFiles%\\Zed\\Zed.exe"], mac: "Zed" },
  goland: {
    // Toolbox puts `goland64.exe` on PATH under a name of its own.
    windowsCommand: "goland64",
    command: "goland",
    windows: [
      "%ProgramFiles%\\JetBrains\\GoLand*\\bin\\goland64.exe",
      "%LOCALAPPDATA%\\Programs\\GoLand\\bin\\goland64.exe",
      "%LOCALAPPDATA%\\JetBrains\\Toolbox\\apps\\goland\\*\\*\\bin\\goland64.exe",
    ],
    mac: "GoLand",
  },
};

const isFile = (target: string): Promise<boolean> => stat(target).then((info) => info.isFile(), () => false);
const exists = (target: string): Promise<boolean> => stat(target).then(() => true, () => false);
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function onPath(name: string): Promise<string | null> {
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!directory) continue;
    const candidate = path.join(directory, name);
    if (await isFile(candidate)) return candidate;
  }
  return null;
}

/** Walks the segments of a path, taking each `*` as the names in that directory, newest first. */
async function withWildcards(prefix: string, segments: readonly string[]): Promise<string | null> {
  const [segment, ...rest] = segments;
  if (segment === undefined) return (await isFile(prefix)) ? prefix : null;
  if (!segment.includes("*")) return withWildcards(path.join(prefix, segment), rest);
  const pattern = new RegExp(`^${segment.split("*").map(escapeRegExp).join(".*")}$`);
  const names = await readdir(prefix).catch((): string[] => []);
  for (const name of names.filter((entry) => pattern.test(entry)).sort().reverse()) {
    const found = await withWildcards(path.join(prefix, name), rest);
    if (found) return found;
  }
  return null;
}

/** An install path with its `%VAR%` expanded and its `*` resolved. */
async function windowsInstall(pattern: string): Promise<string | null> {
  const target = path.normalize(pattern.replace(/%([^%]+)%/g, (_, name: string) => process.env[name] ?? ""));
  const { root } = path.parse(target);
  return withWildcards(root, target.slice(root.length).split(path.sep).filter(Boolean));
}

async function locate(editor: EditorInstall): Promise<Opener | null> {
  if (process.platform === "darwin" && (await exists(`/Applications/${editor.mac}.app`))) {
    return { command: "open", args: ["-a", editor.mac] };
  }
  if (process.platform === "win32") {
    for (const pattern of editor.windows) {
      const executable = await windowsInstall(pattern);
      if (executable) return { command: executable, args: [] };
    }
  }
  const name = process.platform === "win32" ? `${editor.windowsCommand ?? editor.command}.exe` : editor.command;
  const executable = await onPath(name);
  return executable ? { command: executable, args: [] } : null;
}

// What was found is found for good. What was missing is looked for again, in case it is installed later.
const located = new Map<EditorApp, Promise<Opener>>();

async function openerFor(app: OpenApp): Promise<Opener | null> {
  if (app === "files") return fileManager();
  const found = located.get(app) ?? locate(EDITORS[app]).catch(() => null);
  const opener = await found;
  if (opener) located.set(app, Promise.resolve(opener));
  return opener;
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

function launch(opener: Opener, directory: string): Promise<boolean> {
  return new Promise((resolve) => {
    // No shell: the path is one argument, whatever it contains.
    const child = spawnProcess(opener.command, [...opener.args, directory], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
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
    const app: OpenApp = input.app ?? "files";
    const opener = await openerFor(app);
    if (!opener) return { ok: false, error: `没有找到${openAppNames[app]}` };
    if (!(await launch(opener, directory))) return { ok: false, error: `无法用${openAppNames[app]}打开` };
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

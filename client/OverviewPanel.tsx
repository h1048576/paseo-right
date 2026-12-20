import { useAgent, usePaseo, useRpc, useWorkspace, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle, type ViewStyle } from "react-native";
import { useContextUsage, type ContextUsage } from "./agent-watch";
import { contextLevel, formatTokens, samePath } from "./format";
import { OVERVIEW_SHARE } from "./layout";
import { useSidebarView } from "./sidebar";
import { usePinned } from "./pin";
import { listOpenAppsRpc, openAppNames, revealPathRpc, type EditorApp, type OpenApp, type RevealTarget } from "../shared/rpc";

const OPEN_LABEL = "在文件资源管理器中打开";

// Paseo renders the tab strip outside the plugin. Only a standalone overview marks its pane.
const SIDEBAR_STYLE = `
  [data-testid^="workspace-pane-"]:has([data-testid="paseo-right-standalone"])
    > :first-child:has([data-testid="workspace-tabs-row"]) {
    display: none !important;
  }
  [data-testid="split-group-child"]:has(> * > [data-testid^="workspace-pane-"] [data-testid="paseo-right-standalone"]) {
    flex-grow: ${OVERVIEW_SHARE};
  }
`;

type Theme = PluginWorkspacePanelProps["theme"];
type Colors = Theme["colors"];
type Session = { workspaceId: string; agentId: string };

interface Styles {
  root: ViewStyle;
  content: ViewStyle;
  row: ViewStyle;
  main: ViewStyle;
  hint: TextStyle;
  label: TextStyle;
  value: TextStyle;
  divider: ViewStyle;
  meter: ViewStyle;
  track: ViewStyle;
  fill: ViewStyle;
  menuItem: ViewStyle;
}

function useStyles(theme: Theme, compact: boolean): Styles {
  const { colors } = theme;
  return useMemo(() => {
    const gap = compact ? 8 : 10;
    return {
      root: { flex: 1, backgroundColor: colors.surface0 },
      content: {
        padding: compact ? 10 : 12,
        gap: 10,
        backgroundColor: colors.surface1,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 10,
      },
      row: { flexDirection: "row", alignItems: "center", gap },
      main: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap },
      hint: { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 },
      label: { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 },
      value: { color: colors.foreground, fontSize: theme.fontSize?.sm ?? 12, fontVariant: ["tabular-nums"] },
      divider: { height: 1, backgroundColor: colors.border },
      meter: { flex: 1, height: 8, justifyContent: "center" },
      track: { height: 0, borderBottomWidth: 1, borderStyle: "dashed" },
      fill: { position: "absolute", left: 0, top: 3, height: 2, borderRadius: 1 },
      menuItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    };
  }, [colors, compact, theme.fontSize]);
}

interface OtherDirectory {
  readonly target: RevealTarget;
  readonly label: string;
}

/** The workspace and project folders, when the agent runs somewhere beneath them. */
function otherDirectories(cwd: string, workspaceDirectory: string, projectRootPath: string): readonly OtherDirectory[] {
  const others: OtherDirectory[] = [];
  if (workspaceDirectory && !samePath(workspaceDirectory, cwd)) {
    others.push({ target: "workspace", label: "打开工作区目录" });
  }
  if (projectRootPath && !samePath(projectRootPath, cwd) && !samePath(projectRootPath, workspaceDirectory)) {
    others.push({ target: "project", label: "打开项目根目录" });
  }
  return others;
}

const nonNegative = (value: number | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/** The two numbers T3Code shows: tokens in the context window, and the window's size. */
function contextUsage(usage: ContextUsage | null): { used: number | null; max: number | null; percent: number | null } {
  const used = nonNegative(usage?.contextWindowUsedTokens);
  const max = nonNegative(usage?.contextWindowMaxTokens);
  const percent = used !== null && max !== null && max > 0 ? Math.min(100, (used / max) * 100) : null;
  return { used, max, percent };
}

/** Pinned by default: the sidebar stays and follows the session. Unpinned it is a peek that goes away with focus. */
function PinButton({ colors, workspaceId, sessionId }: { colors: Colors; workspaceId: string; sessionId: string }) {
  const [pinned, setPinned] = usePinned(workspaceId, sessionId);
  return (
    <Pressable
      onPress={() => setPinned(!pinned)}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={pinned ? "取消固定" : "固定侧栏"}
      style={{ padding: 2 }}
    >
      <Icon name={pinned ? "Pin" : "PinOff"} size={14} color={pinned ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}

interface PathRowProps {
  workspaceId: string;
  sessionId: string;
  agentId: string | null;
  styles: Styles;
  colors: Colors;
  cwd: string;
}

const PathRow = memo(function PathRow({ styles, colors, workspaceId, sessionId, agentId, cwd }: PathRowProps) {
  const toast = useToast();
  const reveal = useRpc(revealPathRpc);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const listApps = useRpc(listOpenAppsRpc);
  const [editors, setEditors] = useState<readonly EditorApp[] | null>(null);
  const loading = useRef(false);

  const toggleMenu = () => {
    setMenuOpen(!menuOpen);
    if (menuOpen || editors || loading.current) return;
    loading.current = true;
    void listApps({}).then(
      (result) => setEditors(result.apps),
      () => toast.error("无法获取编辑器列表"),
    ).finally(() => { loading.current = false; });
  };

  const openDirectory = async (target: RevealTarget, app: OpenApp = "files") => {
    setMenuOpen(false);
    setBusy(true);
    try {
      const source = agentId ? { agentId } : { workspaceId };
      const result = await reveal({ ...source, target, app });
      if (!result.ok) toast.error(result.error);
    } catch {
      toast.error("无法打开目录");
    } finally {
      setBusy(false);
    }
  };

  const copyPath = async () => {
    setMenuOpen(false);
    try {
      await copyText(cwd);
      toast.show("已复制路径", { variant: "success" });
    } catch {
      toast.error("复制失败");
    }
  };

  return (
    <View>
      <View style={styles.row}>
        <Pressable
          disabled={busy}
          onPress={() => void openDirectory("cwd")}
          accessibilityRole="button"
          accessibilityLabel={OPEN_LABEL}
          style={styles.main}
        >
          <Icon name="Folder" size={16} color={colors.foreground} />
          <Text style={[styles.hint, { flexShrink: 1 }]} numberOfLines={1}>
            {OPEN_LABEL}
          </Text>
        </Pressable>
        <Pressable
          onPress={toggleMenu}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="更多路径操作"
          style={{ padding: 2 }}
        >
          <Icon name={menuOpen ? "ChevronUp" : "ChevronDown"} size={16} color={colors.foregroundMuted} />
        </Pressable>
        <PinButton colors={colors} workspaceId={workspaceId} sessionId={sessionId} />
      </View>
      {menuOpen ? (
        <View style={{ marginTop: 4 }}>
          {editors?.map((app) => (
            <Pressable
              key={app}
              disabled={busy}
              onPress={() => void openDirectory("cwd", app)}
              accessibilityRole="button"
              style={styles.menuItem}
            >
              <Icon name="AppWindow" size={14} color={colors.foregroundMuted} />
              <Text style={styles.hint}>用 {openAppNames[app]} 打开</Text>
            </Pressable>
          ))}
          <Pressable onPress={() => void copyPath()} accessibilityRole="button" style={styles.menuItem}>
            <Icon name="Copy" size={14} color={colors.foregroundMuted} />
            <Text style={styles.hint}>复制路径</Text>
          </Pressable>
          <OtherDirectories {...{ workspaceId, cwd, colors, styles, busy, openDirectory }} />
        </View>
      ) : null}
    </View>
  );
});

function OtherDirectories({ workspaceId, cwd, colors, styles, busy, openDirectory }: {
  workspaceId: string;
  cwd: string;
  colors: Colors;
  styles: Styles;
  busy: boolean;
  openDirectory(target: RevealTarget): Promise<void>;
}) {
  const workspace = useWorkspace(workspaceId, ({ directory, projectRootPath }) => ({ directory, projectRootPath }));
  return otherDirectories(cwd, workspace?.directory ?? "", workspace?.projectRootPath ?? "").map((other) => (
    <Pressable
      key={other.target}
      disabled={busy}
      onPress={() => void openDirectory(other.target)}
      accessibilityRole="button"
      style={styles.menuItem}
    >
      <Icon name="FolderOpen" size={14} color={colors.foregroundMuted} />
      <Text style={styles.hint} numberOfLines={1}>
        {other.label}
      </Text>
    </Pressable>
  ));
}

const ContextRow = memo(function ContextRow({ styles, colors, workspaceId, agentId }: Session & { styles: Styles; colors: Colors }) {
  const usage = useContextUsage(usePaseo(), workspaceId, agentId);
  return <UsageRow styles={styles} colors={colors} usage={usage} />;
});

function UsageRow({ styles, colors, usage }: { styles: Styles; colors: Colors; usage: ContextUsage | null }) {
  const { used, max, percent } = contextUsage(usage);
  const level = percent === null ? null : contextLevel(percent);
  const fill =
    level === "danger" ? colors.statusDanger : level === "warning" ? colors.statusWarning : colors.statusSuccess;
  const value =
    percent !== null && used !== null && max !== null
      ? `${formatTokens(used)} / ${formatTokens(max)}`
      : used !== null
        ? formatTokens(used)
        : "—";
  const description =
    percent !== null && used !== null && max !== null
      ? `上下文已用 ${Math.round(percent)}%：${used.toLocaleString("en-US")} / ${max.toLocaleString("en-US")} tokens`
      : used !== null
        ? `上下文已用 ${used.toLocaleString("en-US")} tokens`
        : "上下文用量尚未返回";

  return (
    <View style={styles.row} accessible accessibilityLabel={description}>
      <Text style={styles.label}>上下文</Text>
      <View style={styles.meter}>
        <View style={[styles.track, { borderColor: colors.border }]} />
        {percent !== null ? (
          <View style={[styles.fill, { backgroundColor: fill, width: `${Math.max(percent, 2)}%` }]} />
        ) : null}
      </View>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function AgentOverview({ workspaceId, agentId, styles, colors }: Session & { styles: Styles; colors: Colors }) {
  const cwd = useAgent(agentId, (agent) => agent.cwd);
  if (cwd === null) return <Text style={styles.hint}>会话不可用</Text>;
  return (
    <>
      <PathRow styles={styles} colors={colors} workspaceId={workspaceId} sessionId={agentId} agentId={agentId} cwd={cwd} />
      <View style={styles.divider} />
      <ContextRow styles={styles} colors={colors} workspaceId={workspaceId} agentId={agentId} />
    </>
  );
}

function DraftOverview(props: Omit<PathRowProps, "agentId" | "cwd">) {
  const directory = useWorkspace(props.workspaceId, (workspace) => workspace.directory);
  return (
    <>
      <PathRow {...props} agentId={null} cwd={directory ?? ""} />
      <View style={props.styles.divider} />
      <UsageRow styles={props.styles} colors={props.colors} usage={null} />
    </>
  );
}

export function OverviewPanel({ theme, layout, workspaceId }: PluginWorkspacePanelProps) {
  const { colors } = theme;
  const styles = useStyles(theme, layout.compact);
  const view = useSidebarView(workspaceId);
  const hideTabs = Platform.OS === "web" && !layout.compact && view?.standalone;

  return (
    <View style={styles.root} testID={hideTabs ? "paseo-right-standalone" : undefined}>
      {hideTabs ? <style>{SIDEBAR_STYLE}</style> : null}
      <ScrollView contentContainerStyle={styles.content}>
        {view?.agentId ? (
          <AgentOverview styles={styles} colors={colors} workspaceId={workspaceId} agentId={view.agentId} />
        ) : view?.sessionId ? (
          <DraftOverview styles={styles} colors={colors} workspaceId={workspaceId} sessionId={view.sessionId} />
        ) : (
          <Text style={styles.hint}>会话不可用</Text>
        )}
      </ScrollView>
    </View>
  );
}

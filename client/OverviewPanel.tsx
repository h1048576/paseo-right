import { useAgent, usePaseo, useRpc, useWorkspace, useWorkspaceLayout, type PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle, type ViewStyle } from "react-native";
import { useAgentSnapshot, type AgentSnapshot } from "./agent-watch";
import { contextLevel, formatTokens, samePath } from "./format";
import { rememberOverviewPanel } from "./layout";
import { revealPathRpc, type RevealTarget } from "../shared/rpc";

export const OVERVIEW_TITLE = "概览";
const OPEN_LABEL = "在文件资源管理器中打开";

type Theme = PluginAgentPanelProps["theme"];
type Colors = Theme["colors"];
type Usage = AgentSnapshot["lastUsage"];

interface Styles {
  root: ViewStyle;
  content: ViewStyle;
  row: ViewStyle;
  main: ViewStyle;
  texts: ViewStyle;
  path: TextStyle;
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
  const code = Platform.select({ ios: "Menlo", default: "monospace" });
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
      texts: { flex: 1, minWidth: 0, gap: 2 },
      path: { color: colors.foreground, fontSize: theme.fontSize?.code ?? 12, fontFamily: code },
      hint: { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 },
      label: { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 },
      value: { color: colors.foreground, fontSize: theme.fontSize?.sm ?? 12, fontVariant: ["tabular-nums"] },
      divider: { height: 1, backgroundColor: colors.border },
      meter: { flex: 1, height: 8, justifyContent: "center" },
      track: { height: 0, borderBottomWidth: 1, borderStyle: "dashed" },
      fill: { position: "absolute", left: 0, top: 3, height: 2, borderRadius: 1 },
      menuItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    };
  }, [colors, compact, code, theme.fontSize]);
}

interface OtherDirectory {
  readonly target: RevealTarget;
  readonly path: string;
  readonly label: string;
}

/** The workspace and project folders, when the agent runs somewhere beneath them. */
function otherDirectories(cwd: string, workspaceDirectory: string, projectRootPath: string): readonly OtherDirectory[] {
  const others: OtherDirectory[] = [];
  if (workspaceDirectory && !samePath(workspaceDirectory, cwd)) {
    others.push({ target: "workspace", path: workspaceDirectory, label: "打开工作区目录" });
  }
  if (projectRootPath && !samePath(projectRootPath, cwd) && !samePath(projectRootPath, workspaceDirectory)) {
    others.push({ target: "project", path: projectRootPath, label: "打开项目根目录" });
  }
  return others;
}

const nonNegative = (value: number | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/** The two numbers T3Code shows: tokens in the context window, and the window's size. */
function contextUsage(usage: Usage | undefined): { used: number | null; max: number | null; percent: number | null } {
  const used = nonNegative(usage?.contextWindowUsedTokens);
  const max = nonNegative(usage?.contextWindowMaxTokens);
  const percent = used !== null && max !== null && max > 0 ? Math.min(100, (used / max) * 100) : null;
  return { used, max, percent };
}

function PathRow({ styles, colors, agentId, cwd, others }: { styles: Styles; colors: Colors; agentId: string; cwd: string; others: readonly OtherDirectory[] }) {
  const toast = useToast();
  const reveal = useRpc(revealPathRpc);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const openDirectory = async (target: RevealTarget) => {
    setMenuOpen(false);
    setBusy(true);
    try {
      const result = await reveal({ agentId, target });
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
          <View style={styles.texts}>
            <Text style={styles.path} numberOfLines={2}>
              {cwd}
            </Text>
            <Text style={styles.hint} numberOfLines={1}>
              {OPEN_LABEL}
            </Text>
          </View>
        </Pressable>
        <Pressable
          onPress={() => setMenuOpen((value) => !value)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="更多路径操作"
          style={{ padding: 2 }}
        >
          <Icon name={menuOpen ? "ChevronUp" : "ChevronDown"} size={16} color={colors.foregroundMuted} />
        </Pressable>
      </View>
      {menuOpen ? (
        <View style={{ marginTop: 4 }}>
          <Pressable onPress={() => void copyPath()} accessibilityRole="button" style={styles.menuItem}>
            <Icon name="Copy" size={14} color={colors.foregroundMuted} />
            <Text style={styles.hint}>复制路径</Text>
          </Pressable>
          {others.map((other) => (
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
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ContextRow({ styles, colors, usage }: { styles: Styles; colors: Colors; usage: Usage | undefined }) {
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

export function OverviewPanel({ theme, layout, workspaceId, params, tab }: PluginAgentPanelProps) {
  const { colors } = theme;
  const styles = useStyles(theme, layout.compact);
  const { setTitle } = tab;
  const agentId = params.agentId;
  const agent = useAgent(agentId, ({ id, title, cwd }) => ({ id, title, cwd }));
  const workspace = useWorkspace(workspaceId, ({ directory, projectRootPath }) => ({ directory, projectRootPath }));
  const usage = useAgentSnapshot(usePaseo(), workspaceId, agentId)?.lastUsage;

  // Lets the header button and the Command Center item find this panel among the workspace's tabs.
  const panelId = useWorkspaceLayout(workspaceId, (state) =>
    state.tabs.find((item) => item.id === tab.id)?.panelId ?? null,
  );
  useEffect(() => {
    if (panelId) rememberOverviewPanel(panelId);
  }, [panelId]);

  // One tab per session, so each tab is named after its session.
  const title = agent?.title ?? null;
  useEffect(() => {
    setTitle(title ? `${OVERVIEW_TITLE} · ${title}` : null);
  }, [setTitle, title]);

  if (!agent) {
    return (
      <View style={styles.root}>
        <Text style={[styles.hint, { padding: 12 }]}>会话不可用</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <PathRow
          styles={styles}
          colors={colors}
          agentId={agent.id}
          cwd={agent.cwd}
          others={otherDirectories(agent.cwd, workspace?.directory ?? "", workspace?.projectRootPath ?? "")}
        />
        <View style={styles.divider} />
        <ContextRow styles={styles} colors={colors} usage={usage} />
      </ScrollView>
    </View>
  );
}

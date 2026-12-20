/** 19000 → "19K", 1500000 → "1.5M", 820 → "820": the compact token counts T3Code shows. */
export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens < 999.5) return String(Math.round(tokens));
  const [value, unit] = tokens < 999_500 ? [tokens / 1000, "K"] : [tokens / 1_000_000, "M"];
  const text = value < 10 ? value.toFixed(1).replace(/\.0$/, "") : String(Math.round(value));
  return text + unit;
}

export type ContextLevel = "ok" | "warning" | "danger";

/** How full the context window is. Past 90% the provider will compact or refuse, past 70% it is worth a glance. */
export function contextLevel(percent: number): ContextLevel {
  if (percent >= 90) return "danger";
  return percent >= 70 ? "warning" : "ok";
}

/** Same directory, allowing for either separator and for Windows letter case. */
export function samePath(left: string, right: string): boolean {
  const windows = /^[a-z]:/i.test(left) || /^[a-z]:/i.test(right);
  const normalize = (value: string) => {
    const unified = value.replace(/\\/g, "/").replace(/\/+$/, "");
    return windows ? unified.toLowerCase() : unified;
  };
  return normalize(left) === normalize(right);
}

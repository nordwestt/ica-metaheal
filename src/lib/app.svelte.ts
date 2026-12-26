import type { AppContext } from "@immich-community-apps/sdk";

export type Settings = { chat: boolean; screenshots: boolean; captions: boolean; confetti: boolean };

let current: AppContext | null = null;
export const setCtx = (c: AppContext) => (current = c);
/** The SDK context. Set once in main.ts before the UI mounts. */
export function ctx(): AppContext {
  if (!current) throw new Error("Not connected");
  return current;
}

export const settings = () => ctx().settings.get<Settings>();
export const navigate = (path: string, opts?: { replace?: boolean }) => ctx().router.navigate(path, opts);
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Dates are wall-clock times stored as if UTC (see heal.ts), so always format them as UTC. */
export const formatDay = (ts: number) => new Date(ts).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const formatTime = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
export function formatSpan(times: number[]): string {
  const from = Math.min(...times), to = Math.max(...times);
  if (formatDay(from) !== formatDay(to)) return `${formatDay(from)} – ${formatDay(to)}`;
  return formatTime(from) === formatTime(to) ? `${formatDay(from)}, ${formatTime(from)}` : `${formatDay(from)}, ${formatTime(from)}–${formatTime(to)}`;
}

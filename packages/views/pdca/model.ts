import type { AgentTask, Issue, IssueSubscriber, TimelineEntry } from "@multica/core/types";

// PDCA rules, without any UI. Phases are keyed on status keys because the
// custom statuses of one category belong to different phases.

export type Phase = "P" | "D" | "C" | "A" | "none";
export const PHASES: readonly Phase[] = ["P", "D", "C", "A", "none"];

const PHASE_BY_STATUS = new Map<string, Phase>([
  ["backlog", "P"],
  ["todo", "P"],
  ["planejamento", "P"],
  ["revisao_spec", "P"],
  ["in_progress", "D"],
  ["desenvolvimento", "D"],
  ["auditoria_qa", "D"],
  ["entrega", "D"],
  ["in_review", "C"],
  ["aprovacao_spec", "C"],
  ["teste_homolog", "C"],
  ["teste_entrega", "C"],
  ["fechamento", "C"],
  ["blocked", "A"],
]);

/** An unknown status gets its own group, so no issue disappears. */
export function phaseOf(status: string): Phase {
  return PHASE_BY_STATUS.get(status) ?? "none";
}

const stopped = (phase: Phase) => phase === "C" || phase === "A";

export interface StatusChange {
  at: number;
  from: string;
  to: string;
}

export interface Segment {
  start: number;
  end: number;
  status: string;
  phase: Phase;
}

export interface Piece extends Segment {
  /** An agent or a person was on the issue. */
  live: boolean;
}

export function statusChanges(timeline: readonly TimelineEntry[]): StatusChange[] {
  const out: StatusChange[] = [];
  for (const entry of timeline) {
    if (entry.type !== "activity" || entry.action !== "status_changed") continue;
    const { from, to } = entry.details ?? {};
    const at = Date.parse(entry.created_at);
    if (typeof from === "string" && typeof to === "string" && !Number.isNaN(at)) out.push({ at, from, to });
  }
  return out.sort((a, b) => a.at - b.at);
}

export type Span = readonly [start: number, end: number];

export interface History {
  changes: StatusChange[];
  /** When an agent last finished here, 0 for never. */
  agentStop: number;
  /** When a person last commented, 0 for never. */
  reply: number;
  /** When an agent ran or a person commented, as [start, end]; a run still going ends at Infinity. */
  work?: readonly Span[];
  /** See `trackedSince`. */
  tracked?: number | null;
}

export function historyOf(timeline: readonly TimelineEntry[]): History {
  const last = (match: (entry: TimelineEntry) => boolean) =>
    timeline.reduce((at, entry) => (match(entry) ? Math.max(at, Date.parse(entry.created_at) || 0) : at), 0);
  const byPerson = (e: TimelineEntry) => e.type === "comment" && e.actor_type === "member" && (e.comment_type ?? "comment") === "comment";
  return {
    changes: statusChanges(timeline),
    agentStop: last((e) => e.type === "activity" && (e.action === "task_completed" || e.action === "task_failed")),
    reply: last(byPerson),
    work: timeline.filter(byPerson).map((e) => Date.parse(e.created_at)).filter((at) => at > 0).map((at) => [at, at] as const),
  };
}

export function runSpans(tasks: readonly AgentTask[]): Span[] {
  return tasks.flatMap((task) => {
    const start = Date.parse(task.started_at ?? "");
    if (Number.isNaN(start)) return [];
    const end = Date.parse(task.completed_at ?? "");
    return [[start, Number.isNaN(end) ? (task.status === "running" ? Infinity : start) : Math.max(start, end)] as const];
  });
}

/** Runs and answers closer than this are one conversation; so is the time right after the last one. */
const PAUSE = 30 * 60_000;

/** Conversations, oldest first. The last one reaches `now` while it is still warm. */
export function sessionsOf(work: readonly Span[], now: number): { sessions: Span[]; lastActivity: number } {
  const sessions: [number, number][] = [];
  for (const [start, end] of [...work].sort((a, b) => a[0] - b[0])) {
    if (start > now) continue;
    const last = sessions[sessions.length - 1];
    if (last && start - last[1] <= PAUSE) last[1] = Math.max(last[1], Math.min(end, now));
    else sessions.push([start, Math.min(end, now)]);
  }
  const last = sessions[sessions.length - 1];
  const lastActivity = last?.[1] ?? 0;
  if (last && now - lastActivity <= PAUSE) last[1] = now;
  return { sessions, lastActivity };
}

/** The segments cut where a conversation starts and ends. */
export function piecesOf(segments: readonly Segment[], sessions: readonly Span[]): Piece[] {
  const out: Piece[] = [];
  for (const segment of segments) {
    let at = segment.start;
    const push = (end: number, live: boolean) => {
      if (end > at) out.push({ ...segment, start: at, end, live });
      at = Math.max(at, end);
    };
    for (const [start, end] of sessions) {
      if (end <= at || start >= segment.end) continue;
      push(start, false);
      push(Math.min(end, segment.end), true);
    }
    push(segment.end, false);
  }
  return out;
}

export type Reading = "unread" | "read" | "answered";
export const READINGS: readonly Reading[] = ["unread", "read", "answered"];

export interface Mark {
  reading: Reading;
  at: number;
}

/** The server's own unread mark, the one Multica clears when the issue is opened in any web or desktop app. */
export interface ServerReading {
  /** When the issue became unread, null without a mark. */
  unreadAt: number | null;
  /** The server marks this member when an agent stops here, so no mark means read. */
  tracked: boolean;
}

/**
 * Follows by itself: opening the issue after it stopped reads it, and a
 * person's comment answers it. A mark corrects that until something newer
 * happens or the issue stops again. Without `server` (not loaded, or failed)
 * only this browser's own records count.
 */
export function readingOf(mark: Mark | undefined, stoppedAt: number, reply: number, seen = 0, server?: ServerReading): Reading {
  const marked = mark && mark.at >= stoppedAt ? mark : undefined;
  const unreadAt = server?.unreadAt ?? null;
  const from = Math.max(marked?.at ?? stoppedAt, unreadAt ?? 0);
  if (reply > from) return "answered";
  const reading = marked?.reading ?? "unread";
  if (reading !== "unread") return unreadAt !== null && unreadAt > marked!.at ? "unread" : reading;
  if (unreadAt !== null) return "unread";
  // Marking unread also sets the server's mark: gone means read somewhere else.
  if (server && (marked || server.tracked)) return "read";
  return seen > from ? "read" : "unread";
}

/** Subscriptions for which the server sets an unread mark when an agent stops. */
const TRACKED: readonly string[] = ["creator", "assignee", "commenter", "mentioned", "manual", "autopilot"];

/** Since when the server tracks what this member has read on an issue, null for never. */
export function trackedSince(subscribers: readonly IssueSubscriber[], userId: string): number | null {
  const own = subscribers.find((s) => s.user_type === "member" && s.user_id === userId && TRACKED.includes(s.reason));
  return own ? Date.parse(own.created_at) || null : null;
}

/** One segment per status, from creation until now. */
export function segmentsOf(
  issue: Pick<Issue, "created_at" | "status">,
  changes: readonly StatusChange[],
  now: number,
): Segment[] {
  const out: Segment[] = [];
  let start = Date.parse(issue.created_at);
  let status = changes[0]?.from ?? issue.status;
  const push = (end: number) => {
    if (end > start) out.push({ start, end, status, phase: phaseOf(status) });
    start = Math.max(start, end);
  };
  for (const change of changes) {
    push(change.at);
    status = change.to;
  }
  // The list is refreshed apart from the history and can be ahead of it.
  status = issue.status;
  push(Math.max(now, start + 1));
  return out;
}

/**
 * When the current stretch began. Conferir and Agir are one stretch: an issue
 * moving between them has been stopped the whole time.
 */
export function phaseSince(segments: readonly Segment[]): number {
  const last = segments[segments.length - 1];
  if (!last) return 0;
  let since = last.start;
  for (let i = segments.length - 2; i >= 0; i--) {
    const segment = segments[i]!;
    const same = segment.phase === last.phase || (stopped(segment.phase) && stopped(last.phase));
    if (!same) break;
    since = segment.start;
  }
  return since;
}

/** Time in conversation is not waiting. */
export function totals(segments: readonly (Segment & { live?: boolean })[], from: number, now: number): { doing: number; waiting: number } {
  const sum = { doing: 0, waiting: 0 };
  for (const segment of segments) {
    const ms = Math.max(0, Math.min(segment.end, now) - Math.max(segment.start, from));
    if (segment.phase === "D") sum.doing += ms;
    else if (stopped(segment.phase) && !segment.live) sum.waiting += ms;
  }
  return sum;
}

/** Issues an agent is executing right now; queued work does not count. */
export function runningIssueIds(tasks: readonly AgentTask[]): Set<string> {
  return new Set(tasks.filter((task) => task.status === "running" && task.issue_id).map((task) => task.issue_id));
}

export interface Row {
  issue: Issue;
  phase: Phase;
  segments: Segment[];
  pieces: Piece[];
  /** The last run, comment or status change. */
  lastActivity: number;
  /** In conversation right now, or a moment ago. */
  live: boolean;
  since: number;
  running: boolean;
  /** The last stop: entering Conferir/Agir, or an agent finishing there. */
  stoppedAt: number;
  /** When an agent last finished here, 0 for never or unknown. */
  agentStop: number;
  reading: Reading;
  /** False until the history arrived: `since` is then only a fallback. */
  exact: boolean;
}

export type Group = "waiting" | "answered" | "doing" | "plan" | "none";
export const GROUPS: readonly Group[] = ["waiting", "answered", "doing", "plan", "none"];

/** A stopped issue an agent is already on waits for the agent, not for a person. */
function groupOf(row: Row): Group {
  if (row.running || row.phase === "D") return "doing";
  if (stopped(row.phase)) return row.reading === "answered" ? "answered" : "waiting";
  return row.phase === "P" ? "plan" : "none";
}

export function buildRow(
  issue: Issue,
  history: History | undefined,
  running: ReadonlySet<string>,
  now: number,
  mark?: Mark,
  seen = 0,
  /** Undefined while the server's unread marks are unknown. */
  unreadAt?: number | null,
): Row {
  const segments = history ? segmentsOf(issue, history.changes, now) : [];
  const since = history ? phaseSince(segments) : Date.parse(issue.updated_at);
  const agentStop = history?.agentStop ?? 0;
  const stoppedAt = Math.max(since, agentStop);
  const entered = segments[segments.length - 1]?.start;
  const { sessions, lastActivity } = sessionsOf(
    [...(history?.work ?? []), ...[agentStop, entered ?? 0].filter((at) => at > 0).map((at) => [at, at] as const)],
    now,
  );
  // Only an agent's stop sets the mark, and only for whoever was subscribed by then.
  const tracked = agentStop >= since && history?.tracked != null && history.tracked <= agentStop;
  const server = unreadAt === undefined ? undefined : { unreadAt, tracked };
  return {
    issue,
    phase: phaseOf(issue.status),
    segments,
    pieces: piecesOf(segments, sessions),
    lastActivity,
    live: lastActivity > 0 && now - lastActivity <= PAUSE,
    since,
    stoppedAt,
    agentStop,
    // Without the history a new stop cannot be told from an old one.
    reading: history ? readingOf(mark, stoppedAt, history.reply, seen, server) : (mark?.reading ?? "unread"),
    running: running.has(issue.id),
    exact: history !== undefined,
  };
}

/** Every group with whoever stopped first on top. */
export function groupRows(rows: readonly Row[]): Record<Group, Row[]> {
  const out: Record<Group, Row[]> = { waiting: [], answered: [], doing: [], plan: [], none: [] };
  for (const row of rows) out[groupOf(row)].push(row);
  for (const group of GROUPS) {
    // An agent that has just answered sends the issue to the end of the queue.
    const at = (row: Row) => (group === "waiting" || group === "answered" ? row.stoppedAt : row.since);
    out[group].sort((a, b) => at(a) - at(b) || a.issue.number - b.issue.number);
  }
  return out;
}

export function formatSpan(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 1) return "<1min";
  if (minutes < 60) return `${minutes}min`;
  if (minutes < 1440) {
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)}h${rest ? String(rest).padStart(2, "0") : ""}`;
  }
  return `${Math.floor(minutes / 1440)}d`;
}

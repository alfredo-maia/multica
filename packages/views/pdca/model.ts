import type { AgentTask, Issue, TimelineEntry } from "@multica/core/types";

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

export function totals(segments: readonly Segment[], from: number, now: number): { doing: number; waiting: number } {
  const sum = { doing: 0, waiting: 0 };
  for (const segment of segments) {
    const ms = Math.max(0, Math.min(segment.end, now) - Math.max(segment.start, from));
    if (segment.phase === "D") sum.doing += ms;
    else if (stopped(segment.phase)) sum.waiting += ms;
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
  since: number;
  running: boolean;
  /** False until the history arrived: `since` is then only a fallback. */
  exact: boolean;
}

export type Group = "waiting" | "doing" | "plan" | "none";
export const GROUPS: readonly Group[] = ["waiting", "doing", "plan", "none"];

/** A stopped issue an agent is already on waits for the agent, not for a person. */
function groupOf(row: Row): Group {
  if (row.running || row.phase === "D") return "doing";
  if (stopped(row.phase)) return "waiting";
  return row.phase === "P" ? "plan" : "none";
}

export function buildRow(
  issue: Issue,
  changes: readonly StatusChange[] | undefined,
  running: ReadonlySet<string>,
  now: number,
): Row {
  const segments = changes ? segmentsOf(issue, changes, now) : [];
  return {
    issue,
    phase: phaseOf(issue.status),
    segments,
    since: changes ? phaseSince(segments) : Date.parse(issue.updated_at),
    running: running.has(issue.id),
    exact: changes !== undefined,
  };
}

/** Every group with whoever stopped first on top. */
export function groupRows(rows: readonly Row[]): Record<Group, Row[]> {
  const out: Record<Group, Row[]> = { waiting: [], doing: [], plan: [], none: [] };
  for (const row of rows) out[groupOf(row)].push(row);
  for (const group of GROUPS) out[group].sort((a, b) => a.since - b.since || a.issue.number - b.issue.number);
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

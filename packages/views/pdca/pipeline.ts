import { issueStatusWorkflow, defaultWorkflow } from "@multica/core/issue-workflows";
import type { AgentTask, IssueWorkflow, Project } from "@multica/core/types";
import type { Group, Row } from "./model";

// The same queue seen through a Multica workflow: its columns take the place
// of the PDCA phases. There every column belongs to an agent, so an issue waits
// for a person whenever no agent is on it, whatever its column.

/** Issues on a status their workflow does not list. */
export const OUTSIDE = "outside";

const ACTIVE: readonly string[] = ["queued", "dispatched", "waiting_local_directory", "running"];

/** Issues an agent is on or about to start. */
export function activeIssueIds(tasks: readonly AgentTask[]): Set<string> {
  return new Set(tasks.filter((task) => ACTIVE.includes(task.status) && task.issue_id).map((task) => task.issue_id));
}

/** When the issue entered the column it is on. */
export const stageSince = (row: Row) => row.segments[row.segments.length - 1]?.start ?? row.since;

export function stageGroupOf(row: Row, active: ReadonlySet<string>, unstarted: (status: string) => boolean): Group {
  const { id, status } = row.issue;
  if (active.has(id)) return "doing";
  // Triage that ended without moving the issue on is waiting for an approval.
  const triaged = status !== "backlog" && row.agentStop > 0 && row.agentStop >= stageSince(row);
  if (unstarted(status) && !triaged) return "plan";
  return row.reading === "answered" ? "answered" : "waiting";
}

/** Whoever stopped first on top; the rest by time on their column. */
export function groupStages(
  rows: readonly Row[],
  active: ReadonlySet<string>,
  unstarted: (status: string) => boolean,
): Record<Group, Row[]> {
  const out: Record<Group, Row[]> = { waiting: [], answered: [], doing: [], plan: [], none: [] };
  for (const row of rows) out[stageGroupOf(row, active, unstarted)].push(row);
  const sort = (list: Row[], at: (row: Row) => number) => list.sort((a, b) => at(a) - at(b) || a.issue.number - b.issue.number);
  sort(out.waiting, (row) => row.stoppedAt);
  sort(out.answered, (row) => row.stoppedAt);
  sort(out.doing, stageSince);
  sort(out.plan, stageSince);
  return out;
}

/** Each workflow with open issues, the one with most first. No issue is left out. */
export function rowsByWorkflow(
  rows: readonly Row[],
  workflows: readonly IssueWorkflow[],
  projects: readonly Project[] | undefined,
): { workflow: IssueWorkflow; rows: Row[] }[] {
  const out = new Map<string, { workflow: IssueWorkflow; rows: Row[] }>();
  for (const row of rows) {
    const workflow = issueStatusWorkflow(workflows, projects, row.issue) ?? defaultWorkflow(workflows) ?? workflows[0];
    if (!workflow) continue;
    const entry = out.get(workflow.id) ?? { workflow, rows: [] };
    entry.rows.push(row);
    out.set(workflow.id, entry);
  }
  return [...out.values()].sort((a, b) => b.rows.length - a.rows.length || a.workflow.name.localeCompare(b.workflow.name));
}

/** The column an issue counts on. */
export function stageOf(workflow: IssueWorkflow, status: string): string {
  return workflow.steps.some((step) => step.status_key === status) ? status : OUTSIDE;
}

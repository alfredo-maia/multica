import { describe, expect, it } from "vitest";
import type { AgentTask, Issue, IssueWorkflow, Project } from "@multica/core/types";
import { buildRow, type Mark } from "./model";
import { OUTSIDE, activeIssueIds, groupStages, rowsByWorkflow, stageOf } from "./pipeline";

const H = 3_600_000;
const NOW = 1_000 * H;
const iso = (hours: number) => new Date(NOW - hours * H).toISOString();
let number = 0;
/** [status, hours ago it was entered], and when an agent last finished. */
function row(id: string, [status, entered]: [string, number], agentStop?: number, extra: { project_id?: string; mark?: Mark } = {}) {
  const issue = { id, number: ++number, status, project_id: extra.project_id ?? null, created_at: iso(100), updated_at: iso(1) } as Issue;
  const changes = [{ at: NOW - entered * H, from: "backlog", to: status }];
  return buildRow(issue, { changes, agentStop: agentStop === undefined ? 0 : NOW - agentStop * H, reply: 0 }, new Set(), NOW, extra.mark);
}
const unstarted = (status: string) => status === "backlog" || status === "todo";
const workflow = (id: string, is_default: boolean, keys: string[]) =>
  ({ id, name: id, is_default, steps: keys.map((status_key) => ({ status_key, handler: { type: "none" }, instructions: "" })) }) as unknown as IssueWorkflow;

describe("pipeline", () => {
  it("queues whatever column has no agent on it, first stopped first", () => {
    const rows = [
      row("tested", ["teste_entrega", 9], 2),
      row("idle", ["desenvolvimento", 20], 5),
      row("never-ran", ["desenvolvimento", 3]),
      row("busy", ["desenvolvimento", 30], 25),
      row("triaged", ["todo", 10], 8),
      row("new", ["todo", 10]),
      row("parked", ["backlog", 10], 1),
      row("answered", ["blocked", 10], 9, { mark: { reading: "answered", at: NOW } }),
    ];
    const groups = groupStages(rows, new Set(["busy"]), unstarted);
    const ids = (list: typeof rows) => list.map((item) => item.issue.id);
    expect(ids(groups.waiting)).toEqual(["triaged", "idle", "never-ran", "tested"]);
    expect(ids(groups.answered)).toEqual(["answered"]);
    expect(ids(groups.doing)).toEqual(["busy"]);
    expect(ids(groups.plan)).toEqual(["new", "parked"]);
  });

  it("does not take an earlier column's run for the triage", () => {
    expect(groupStages([row("back", ["todo", 2], 6)], new Set(), unstarted).plan).toHaveLength(1);
  });

  it("counts a queued run as the agent's turn, not a finished one", () => {
    const task = (issue_id: string, status: string) => ({ issue_id, status }) as AgentTask;
    expect([...activeIssueIds([task("a", "queued"), task("b", "running"), task("c", "completed"), task("d", "deferred"), task("", "running")])]).toEqual(["a", "b"]);
  });

  it("gives every issue a workflow, the busiest first", () => {
    const fast = workflow("fast", false, ["todo", "desenvolvimento"]);
    const standard = workflow("standard", true, ["todo"]);
    const projects = [{ id: "p", workflow_id: "fast" }] as Project[];
    const rows = [row("none", ["todo", 1]), row("a", ["todo", 1], 0, { project_id: "p" }), row("b", ["todo", 1], 0, { project_id: "p" }), row("hidden", ["todo", 1], 0, { project_id: "gone" }), row("c", ["todo", 1], 0, { project_id: "p" })];
    expect(rowsByWorkflow(rows, [standard, fast], projects).map((item) => [item.workflow.id, item.rows.length])).toEqual([["fast", 3], ["standard", 2]]);
    expect(stageOf(fast, "desenvolvimento")).toBe("desenvolvimento");
    expect(stageOf(fast, "in_review")).toBe(OUTSIDE);
  });
});

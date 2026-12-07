// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AgentTask, Issue, TimelineEntry } from "@multica/core/types";
import { buildRow, formatSpan, groupRows, phaseOf, phaseSince, runningIssueIds, segmentsOf, statusChanges, totals } from "./model";

const T0 = Date.parse("2026-01-01T00:00:00Z");
const H = 3_600_000;
const iso = (hours: number) => new Date(T0 + hours * H).toISOString();
const change = (hours: number, from: string, to: string) => ({ at: T0 + hours * H, from, to });
const issue = (id: string, status: string, number = 1) =>
  ({ id, number, status, created_at: iso(0), updated_at: iso(0) }) as Issue;
const none = new Set<string>();

describe("pdca model", () => {
  it("reads only status changes, oldest first", () => {
    const entry = (hours: number, over: Partial<TimelineEntry>) =>
      ({ type: "activity", id: String(hours), created_at: iso(hours), ...over }) as TimelineEntry;
    expect(
      statusChanges([
        entry(3, { action: "status_changed", details: { from: "in_progress", to: "blocked" } }),
        entry(2, { type: "comment", content: "x" }),
        entry(1, { action: "status_changed", details: { from: "todo", to: "in_progress" } }),
        entry(4, { action: "status_changed", details: {} }),
        entry(5, { action: "task_completed" }),
      ]),
    ).toEqual([change(1, "todo", "in_progress"), change(3, "in_progress", "blocked")]);
  });

  it("restarts the clock when an issue returns to a phase", () => {
    const changes = [change(1, "todo", "in_progress"), change(2, "in_progress", "blocked"), change(5, "blocked", "in_progress"), change(8, "in_progress", "blocked")];
    const segments = segmentsOf(issue("a", "blocked"), changes, T0 + 10 * H);
    expect(segments.map((s) => s.phase)).toEqual(["P", "D", "A", "D", "A"]);
    expect(phaseSince(segments)).toBe(T0 + 8 * H);
    expect(totals(segments, T0, T0 + 10 * H)).toEqual({ doing: 4 * H, waiting: 5 * H });
    expect(totals(segments, T0 + 4 * H, T0 + 10 * H)).toEqual({ doing: 3 * H, waiting: 3 * H });
  });

  it("counts Conferir and Agir as one stop", () => {
    const changes = [change(1, "todo", "in_progress"), change(2, "in_progress", "in_review"), change(5, "in_review", "blocked")];
    expect(phaseSince(segmentsOf(issue("a", "blocked"), changes, T0 + 9 * H))).toBe(T0 + 2 * H);
  });

  it("uses the creation date without history", () => {
    const segments = segmentsOf(issue("a", "blocked"), [], T0 + 3 * H);
    expect(segments).toHaveLength(1);
    expect(phaseSince(segments)).toBe(T0);
  });

  it("keeps every issue in exactly one group, unknown statuses included", () => {
    const rows = ["backlog", "in_progress", "in_review", "blocked", "toString", "novo_status"].map((status, i) =>
      buildRow(issue(status, status, i), [], none, T0 + H),
    );
    const groups = groupRows(rows);
    expect(Object.values(groups).flat()).toHaveLength(rows.length);
    expect(groups.none.map((row) => row.issue.id)).toEqual(["toString", "novo_status"]);
    expect(phaseOf("novo_status")).toBe("none");
  });

  it("queues whoever stopped first, without the ones an agent is on", () => {
    const at = (id: string, hours: number, running = none) =>
      buildRow(issue(id, "blocked"), [change(hours, "in_progress", "blocked")], running, T0 + 9 * H);
    const groups = groupRows([at("late", 5), at("early", 2), at("busy", 1, new Set(["busy"]))]);
    expect(groups.waiting.map((row) => row.issue.id)).toEqual(["early", "late"]);
    expect(groups.doing.map((row) => row.issue.id)).toEqual(["busy"]);
  });

  it("treats only running tasks as work in progress", () => {
    const task = (issue_id: string, status: string) => ({ issue_id, status }) as AgentTask;
    expect([...runningIssueIds([task("a", "running"), task("b", "queued"), task("", "running")])]).toEqual(["a"]);
  });

  it("formats spans", () => {
    expect([0, 5 * 60_000, H, 1.5 * H, 49 * H].map(formatSpan)).toEqual(["<1min", "5min", "1h", "1h30", "2d"]);
  });
});

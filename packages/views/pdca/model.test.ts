// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AgentTask, Issue, IssueSubscriber, TimelineEntry } from "@multica/core/types";
import { buildRow, formatSpan, groupRows, historyOf, phaseOf, phaseSince, readingOf, runSpans, runningIssueIds, segmentsOf, statusChanges, totals, trackedSince } from "./model";

const T0 = Date.parse("2026-01-01T00:00:00Z");
const H = 3_600_000;
const iso = (hours: number) => new Date(T0 + hours * H).toISOString();
const change = (hours: number, from: string, to: string) => ({ at: T0 + hours * H, from, to });
const issue = (id: string, status: string, number = 1) =>
  ({ id, number, status, created_at: iso(0), updated_at: iso(0) }) as Issue;
const none = new Set<string>();
const past = (changes: ReturnType<typeof change>[], over = {}) => ({ changes, agentStop: 0, reply: 0, ...over });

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
      buildRow(issue(status, status, i), past([]), none, T0 + H),
    );
    const groups = groupRows(rows);
    expect(Object.values(groups).flat()).toHaveLength(rows.length);
    expect(groups.none.map((row) => row.issue.id)).toEqual(["toString", "novo_status"]);
    expect(phaseOf("novo_status")).toBe("none");
  });

  it("queues whoever stopped first, without the ones an agent is on", () => {
    const at = (id: string, hours: number, running = none) =>
      buildRow(issue(id, "blocked"), past([change(hours, "in_progress", "blocked")]), running, T0 + 9 * H);
    const groups = groupRows([at("late", 5), at("early", 2), at("busy", 1, new Set(["busy"]))]);
    expect(groups.waiting.map((row) => row.issue.id)).toEqual(["early", "late"]);
    expect(groups.doing.map((row) => row.issue.id)).toEqual(["busy"]);
  });

  it("treats only running tasks as work in progress", () => {
    const task = (issue_id: string, status: string) => ({ issue_id, status }) as AgentTask;
    expect([...runningIssueIds([task("a", "running"), task("b", "queued"), task("", "running")])]).toEqual(["a"]);
  });

  it("finds the last agent stop and the last comment by a person", () => {
    const entry = (hours: number, over: Partial<TimelineEntry>) => ({ id: String(hours), created_at: iso(hours), ...over }) as TimelineEntry;
    expect(
      historyOf([
        entry(1, { type: "activity", action: "task_completed" }),
        entry(2, { type: "activity", action: "task_failed" }),
        entry(3, { type: "comment", actor_type: "member", comment_type: "comment" }),
        entry(4, { type: "comment", actor_type: "agent", comment_type: "comment" }),
        entry(5, { type: "comment", actor_type: "member", comment_type: "system" }),
      ]),
    ).toEqual({ changes: [], agentStop: T0 + 2 * H, reply: T0 + 3 * H, work: [[T0 + 3 * H, T0 + 3 * H]] });
  });

  it("keeps a mark until the next stop or a later comment", () => {
    expect(readingOf(undefined, 10, 0)).toBe("unread");
    expect(readingOf(undefined, 10, 5)).toBe("unread");
    expect(readingOf(undefined, 10, 12)).toBe("answered");
    expect(readingOf({ reading: "read", at: 11 }, 10, 0)).toBe("read");
    expect(readingOf({ reading: "read", at: 11 }, 10, 12)).toBe("answered");
    expect(readingOf({ reading: "unread", at: 13 }, 10, 12)).toBe("unread");
    expect(readingOf({ reading: "answered", at: 11 }, 20, 12)).toBe("unread");
  });

  it("reads an issue that was open after it stopped", () => {
    expect(readingOf(undefined, 10, 0, 9)).toBe("unread");
    expect(readingOf(undefined, 10, 0, 11)).toBe("read");
    expect(readingOf({ reading: "unread", at: 12 }, 10, 0, 11)).toBe("unread");
    expect(readingOf({ reading: "unread", at: 12 }, 10, 0, 13)).toBe("read");
    expect(readingOf({ reading: "answered", at: 12 }, 10, 0, 13)).toBe("answered");
  });

  it("follows the server's unread mark", () => {
    const server = (unreadAt: number | null, tracked = true) => ({ unreadAt, tracked });
    // Tracked: opened in another app clears the mark.
    expect(readingOf(undefined, 10, 0, 0, server(10))).toBe("unread");
    expect(readingOf(undefined, 10, 0, 0, server(null))).toBe("read");
    expect(readingOf(undefined, 10, 12, 0, server(10))).toBe("answered");
    // Marked unread by hand after it was seen, answered or marked here.
    expect(readingOf(undefined, 10, 0, 13, server(12))).toBe("unread");
    expect(readingOf(undefined, 10, 11, 0, server(12))).toBe("unread");
    expect(readingOf({ reading: "answered", at: 11 }, 10, 0, 0, server(12))).toBe("unread");
    expect(readingOf({ reading: "answered", at: 13 }, 10, 0, 0, server(12))).toBe("answered");
    // Marked unread here, then read elsewhere.
    expect(readingOf({ reading: "unread", at: 12 }, 10, 0, 0, server(null, false))).toBe("read");
    // Not tracked: no mark says nothing.
    expect(readingOf(undefined, 10, 0, 0, server(null, false))).toBe("unread");
    expect(readingOf(undefined, 10, 0, 11, server(null, false))).toBe("read");
  });

  it("trusts a missing mark only when the server would have set one", () => {
    const changes = [change(1, "in_progress", "blocked")];
    const reading = (agentStop: number, tracked: number | null, unreadAt?: number | null) =>
      buildRow(issue("a", "blocked"), past(changes, { agentStop: T0 + agentStop * H, tracked }), none, T0 + 9 * H, undefined, 0, unreadAt).reading;
    expect(reading(2, T0, null)).toBe("read");
    expect(reading(2, T0, T0 + 2 * H)).toBe("unread");
    expect(reading(2, T0)).toBe("unread");
    expect(reading(2, null, null)).toBe("unread");
    expect(reading(2, T0 + 3 * H, null)).toBe("unread");
    expect(reading(0.5, T0, null)).toBe("unread");
  });

  it("is tracked by a subscription of one's own, not by a delegated one", () => {
    const own = (reason: string, user_id = "me") =>
      ({ user_type: "member", user_id, reason, created_at: iso(1) }) as IssueSubscriber;
    expect(trackedSince([own("creator", "other"), own("commenter")], "me")).toBe(T0 + H);
    expect(trackedSince([own("creator", "other"), own("delegated")], "me")).toBeNull();
  });

  it("takes an answered issue out of the queue until an agent stops on it again", () => {
    const changes = [change(1, "in_progress", "blocked")];
    const mark = { reading: "answered" as const, at: T0 + 3 * H };
    const group = (agentStop: number) =>
      groupRows([buildRow(issue("a", "blocked"), past(changes, { agentStop }), none, T0 + 9 * H, mark)]);
    expect(group(T0 + 2 * H).answered).toHaveLength(1);
    expect(group(T0 + 4 * H).waiting).toHaveLength(1);
  });

  it("shows a blocked issue someone is answering as active, not stopped", () => {
    const run = (from: number, to: number | null) =>
      ({ status: to === null ? "running" : "completed", started_at: iso(from), completed_at: to === null ? null : iso(to) }) as AgentTask;
    const runs = [run(1, 1.2), run(1.5, 2), run(15, 15.1)];
    const at = (now: number, tasks = runs, ids = none) =>
      buildRow(issue("a", "blocked"), past([change(1, "todo", "blocked")], { agentStop: T0 + 15.1 * H, work: runSpans(tasks) }), ids, T0 + now * H);
    const shape = (row: ReturnType<typeof at>) => row.pieces.map((p) => [p.status, p.live, Math.round(((p.end - p.start) / H) * 10) / 10]);
    const warm = at(15.2);
    expect(shape(warm)).toEqual([["todo", false, 1], ["blocked", true, 1], ["blocked", false, 13], ["blocked", true, 0.2]]);
    expect(warm.live).toBe(true);
    expect(totals(warm.pieces, T0, T0 + 15.2 * H).waiting).toBeCloseTo(13 * H);
    const cold = at(20);
    expect(cold.live).toBe(false);
    expect(cold.lastActivity).toBeCloseTo(T0 + 15.1 * H);
    expect(cold.pieces.at(-1)).toMatchObject({ live: false, end: T0 + 20 * H });
    expect(at(20, [...runs, run(16, null)], new Set(["a"])).pieces.at(-1)).toMatchObject({ live: true, start: T0 + 16 * H });
  });

  it("sends an issue to the end of the queue when an agent has just answered", () => {
    const at = (id: string, entered: number, agentStop: number) =>
      buildRow(issue(id, "blocked"), past([change(entered, "todo", "blocked")], { agentStop: T0 + agentStop * H }), none, T0 + 9 * H);
    expect(groupRows([at("old-just-answered", 1, 8), at("newer-idle", 3, 4)]).waiting.map((row) => row.issue.id)).toEqual(["newer-idle", "old-just-answered"]);
  });

  it("formats spans", () => {
    expect([0, 5 * 60_000, H, 1.5 * H, 49 * H].map(formatSpan)).toEqual(["<1min", "5min", "1h", "1h30", "2d"]);
  });
});

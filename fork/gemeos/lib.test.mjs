import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildTeams, decide, diffAgent, indexTeams, parseTwinName, twinEnv, twinName, updateArgs,
} from "./lib.mjs";

const config = {
  separator: "@",
  agents: ["exec"],
  machines: { a: { daemon_id: "d-a" }, b: { daemon_id: "d-b" }, c: { daemon_id: "d-c" } },
};
const runtimes = [
  { id: "r-a", daemon_id: "d-a" },
  { id: "r-b", daemon_id: "d-b" },
  { id: "r-c", daemon_id: "d-c" },
];
const agent = (id, name, runtime_id, extra = {}) => ({ id, name, runtime_id, max_concurrent_tasks: 2, ...extra });

test("twin names round-trip, last separator wins", () => {
  assert.equal(twinName("exec", "a", "@"), "exec@a");
  assert.equal(twinName("exec", "a"), "exec-a");
  assert.deepEqual(parseTwinName("exec@a", "@"), { canonical: "exec", machine: "a" });
  assert.deepEqual(parseTwinName("x@y@b", "@"), { canonical: "x@y", machine: "b" });
  assert.deepEqual(parseTwinName("exec", "@"), { canonical: "exec", machine: null });
});

test("buildTeams maps the canonical to its own machine and rejects misplaced twins", () => {
  const agents = [
    agent("1", "exec", "r-a"),
    agent("2", "exec@b", "r-b"),
    agent("3", "exec@c", "r-a"), // named c, runs on a
    agent("4", "exec@b", "r-b", { archived_at: "2026-01-01" }),
  ];
  const teams = buildTeams(agents, runtimes, config);
  assert.deepEqual(Object.keys(teams.exec.byMachine).sort(), ["a", "b"]);
  assert.match(teams.exec.problems.join(), /exec@c: runtime is on a/);
  const index = indexTeams(teams);
  assert.deepEqual(index.get("2"), { team: "exec", machine: "b" });
});

test("diffAgent ignores model and runtime, compares skills by id", () => {
  const src = { instructions: "x", model: "m1", runtime_id: "r-a", skills: [{ id: "s2" }, { id: "s1" }], max_concurrent_tasks: 3 };
  const dst = { instructions: "x", model: "m2", runtime_id: "r-b", skills: [{ id: "s1" }, { id: "s2" }], max_concurrent_tasks: 3 };
  assert.deepEqual(diffAgent(src, dst), []);
  assert.deepEqual(diffAgent({ ...src, instructions: "y" }, { ...dst, skills: [] }), ["instructions", "skills"]);
  assert.deepEqual(updateArgs({ instructions: "y", max_concurrent_tasks: 3 }, ["instructions", "max_concurrent_tasks"]),
    ["--instructions", "y", "--max-concurrent-tasks", "3"]);
});

test("twinEnv rewrites only the agent's own id", () => {
  assert.deepEqual(twinEnv({ SNK_AGENT_ID: "canon", TOKEN: "t" }, "twin"), { SNK_AGENT_ID: "twin", TOKEN: "t" });
  assert.deepEqual(twinEnv({ TOKEN: "t" }, "twin"), { TOKEN: "t" });
});

const teams = buildTeams(
  [agent("A", "exec", "r-a"), agent("B", "exec@b", "r-b"), agent("C", "exec@c", "r-c")],
  runtimes, config,
);
const index = indexTeams(teams);
const base = (assignee, extra = {}) => ({
  issue: { assignee_id: assignee, status: "desenvolvimento" },
  runs: [], affinity: null, member: index.get(assignee), team: teams.exec,
  ready: new Set(["a", "b", "c"]), load: {}, ...extra,
});

test("decide keeps work on a ready machine", () => {
  assert.equal(decide(base("A")).action, "keep");
});

test("decide never moves an issue with a run in progress", () => {
  const d = decide(base("A", { ready: new Set(["b"]), runs: [{ id: "x", agent_id: "A", status: "running" }] }));
  assert.equal(d.action, "keep");
});

test("decide moves off a down machine to the twin with most room and cancels its queued run", () => {
  const d = decide(base("A", {
    ready: new Set(["b", "c"]),
    load: { B: 2 },
    runs: [{ id: "q", agent_id: "A", status: "queued" }, { id: "old", agent_id: "A", status: "completed" }],
  }));
  assert.deepEqual(d, { action: "move", machine: "c", to: "C", cancel: ["q"], reason: "a is not ready" });
});

test("decide follows affinity back when its machine is ready", () => {
  const d = decide(base("B", { affinity: "a" }));
  assert.equal(d.action, "move");
  assert.equal(d.to, "A");
});

test("decide keeps the issue when no ready twin has room", () => {
  const d = decide(base("A", { ready: new Set(["b"]), load: { B: 2 } }));
  assert.equal(d.action, "keep");
  assert.match(d.reason, /no ready twin/);
});

test("decide leaves issues waiting on blockers where they are", () => {
  const d = decide({ ...base("A", { ready: new Set(["b"]) }), issue: { assignee_id: "A", status: "todo", blocked_count: 2 } });
  assert.equal(d.action, "keep");
  assert.match(d.reason, /2 blocker/);
});

test("decide leaves blocked statuses and foreign assignees alone", () => {
  assert.equal(decide(base("A", { blocked: ["desenvolvimento"], ready: new Set() })).action, "keep");
  assert.equal(decide({ ...base("A"), member: undefined }).action, "keep");
});

// Shared pieces of the twin tools (sync, router, doctor).
// A "twin" is a copy of an agent bound to another machine's runtime, named
// "<canonical>-<machine>" (not "@", which starts a mention). The canonical agent keeps its name and history and
// is the source of every portable setting.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const DEFAULT_CONFIG = join(homedir(), ".config", "multica-gemeos", "config.json");

export function loadConfig(path = process.env.GEMEOS_CONFIG || DEFAULT_CONFIG) {
  const config = JSON.parse(readFileSync(path, "utf8"));
  for (const key of ["workspace_id", "machines", "agents"]) {
    if (!config[key]) throw new Error(`config ${path}: missing "${key}"`);
  }
  config.separator ??= "-";
  config.no_twins ??= [];
  config.multica_bin ??= "multica";
  config.router ??= {};
  config.router.affinity_key ??= "maquina";
  return config;
}

// Runs the multica CLI and parses its JSON. Secrets go through `input` (stdin)
// so they never reach argv, shell history or logs.
export function makeCli(config, exec = execFileSync) {
  return function cli(args, { input, json = true } = {}) {
    const full = ["--workspace-id", config.workspace_id, ...args];
    if (json && !args.includes("--output") && !["env"].includes(args[1])) full.push("--output", "json");
    const out = exec(config.multica_bin, full, {
      encoding: "utf8",
      input,
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
    if (!json) return out;
    const parsed = JSON.parse(out);
    return parsed;
  };
}

export const list = (value, ...keys) => {
  if (Array.isArray(value)) return value;
  for (const key of keys) if (Array.isArray(value?.[key])) return value[key];
  return [];
};

export const twinName = (canonical, machine, sep = "-") => `${canonical}${sep}${machine}`;

export function parseTwinName(name, sep = "-") {
  const at = name.lastIndexOf(sep);
  if (at <= 0) return { canonical: name, machine: null };
  return { canonical: name.slice(0, at), machine: name.slice(at + sep.length) };
}

// machine key ("coringa") for a runtime, by its daemon_id.
export function machineOfRuntime(runtime, machines) {
  if (!runtime) return null;
  for (const [key, m] of Object.entries(machines)) if (m.daemon_id === runtime.daemon_id) return key;
  return null;
}

// Groups agents into teams: { snk_executor: { canonical, byMachine: { coringa: agent, vps: twin } } }.
// The canonical agent counts for the machine its own runtime is on.
export function buildTeams(agents, runtimes, config) {
  const runtimeById = new Map(runtimes.map((r) => [r.id, r]));
  const live = agents.filter((a) => !a.archived_at);
  const teams = {};
  for (const name of config.agents) {
    const canonical = live.find((a) => a.name === name);
    if (!canonical) continue;
    const team = { canonical, byMachine: {}, problems: [] };
    const home = machineOfRuntime(runtimeById.get(canonical.runtime_id), config.machines);
    if (home) team.byMachine[home] = canonical;
    else team.problems.push(`${name}: runtime is on no configured machine`);
    for (const agent of live) {
      const parsed = parseTwinName(agent.name, config.separator);
      if (parsed.canonical !== name || !parsed.machine) continue;
      const actual = machineOfRuntime(runtimeById.get(agent.runtime_id), config.machines);
      if (actual !== parsed.machine) {
        team.problems.push(`${agent.name}: runtime is on ${actual ?? "no configured machine"}`);
        continue;
      }
      if (team.byMachine[parsed.machine]) {
        team.problems.push(`${agent.name}: ${parsed.machine} already has ${team.byMachine[parsed.machine].name}`);
        continue;
      }
      team.byMachine[parsed.machine] = agent;
    }
    teams[name] = team;
  }
  return teams;
}

// agent id -> { team, machine }
export function indexTeams(teams) {
  const index = new Map();
  for (const [name, team] of Object.entries(teams)) {
    for (const [machine, agent] of Object.entries(team.byMachine)) index.set(agent.id, { team: name, machine });
  }
  return index;
}

// Settings that mean the same thing on every machine. Model, thinking level,
// service tier, runtime and runtime_config depend on the runtime and stay put;
// custom_env and mcp_config are secrets and travel only with --with-secrets.
export const PORTABLE_FIELDS = [
  "description",
  "instructions",
  "custom_args",
  "max_concurrent_tasks",
  "permission_mode",
  "conversation_starters",
];

const norm = (v) => JSON.stringify(v ?? null);

export function diffAgent(source, target) {
  const changes = [];
  for (const field of PORTABLE_FIELDS) {
    if (norm(source[field]) !== norm(target[field])) changes.push(field);
  }
  const ids = (a) => (a.skills ?? []).map((s) => s.id ?? s).sort();
  if (norm(ids(source)) !== norm(ids(target))) changes.push("skills");
  return changes;
}

// `agent update` flags for the changed portable fields.
export function updateArgs(source, changes) {
  const args = [];
  for (const field of changes) {
    const v = source[field];
    if (field === "description") args.push("--description", v ?? "");
    if (field === "instructions") args.push("--instructions", v ?? "");
    if (field === "custom_args") args.push("--custom-args", JSON.stringify(v ?? []));
    if (field === "max_concurrent_tasks") args.push("--max-concurrent-tasks", String(v));
    if (field === "permission_mode") args.push("--permission-mode", v);
    if (field === "conversation_starters") args.push("--conversation-starters", JSON.stringify(v ?? []));
  }
  return args;
}

// Env copied to a twin: same keys and values, except the ones naming the agent
// itself, which must name the twin so audits show who acted.
export function twinEnv(sourceEnv, twinId, selfKeys = ["SNK_AGENT_ID"]) {
  const env = { ...sourceEnv };
  for (const key of selfKeys) if (key in env) env[key] = twinId;
  return env;
}

const ACTIVE_RUN = new Set(["queued", "dispatched", "running", "waiting_local_directory"]);
export const isActiveRun = (run) => ACTIVE_RUN.has(run.status);

// Decides where an issue's work should run. Pure: every input is data.
//   issue:     { assignee_id, status }
//   runs:      the issue's runs (newest first or not, order does not matter)
//   affinity:  machine key stored on the issue, or null
//   member:    { team, machine } for the current assignee (from indexTeams)
//   team:      teams[member.team]
//   ready:     Set of machine keys that are online and passed the doctor
//   load:      { [agentId]: active runs } across the workspace
//   blocked:   statuses the router never touches
// Returns { action: "keep" | "move", to?, machine?, cancel?, reason }.
export function decide({ issue, runs, affinity, member, team, ready, load, blocked = [] }) {
  if (!member || !team) return { action: "keep", reason: "assignee is not in a twin team" };
  if (blocked.includes(issue.status)) return { action: "keep", reason: `status ${issue.status} is not routed` };
  if (issue.blocked_count > 0) return { action: "keep", reason: `waiting on ${issue.blocked_count} blocker(s)` };
  const mine = runs.filter((r) => r.agent_id === issue.assignee_id);
  if (mine.some((r) => r.status === "running" || r.status === "waiting_local_directory")) {
    return { action: "keep", reason: "a run is in progress" };
  }
  const here = member.machine;
  // Affinity wins while its machine is ready.
  if (affinity && ready.has(affinity) && team.byMachine[affinity]) {
    if (affinity === here) return { action: "keep", reason: `affinity ${affinity}` };
    return move(team, affinity, mine, `affinity ${affinity}`);
  }
  if (ready.has(here) && (!affinity || affinity === here)) {
    return { action: "keep", reason: affinity ? `affinity ${here}` : `${here} is ready`, pin: affinity ? undefined : here };
  }
  // Current machine is down (or affinity machine is gone): pick the ready twin with most room.
  let best = null;
  for (const [machine, agent] of Object.entries(team.byMachine)) {
    if (!ready.has(machine)) continue;
    const room = (agent.max_concurrent_tasks ?? 1) - (load[agent.id] ?? 0);
    if (room <= 0) continue;
    if (!best || room > best.room || (room === best.room && machine < best.machine)) best = { machine, room };
  }
  if (!best) return { action: "keep", reason: "no ready twin with room" };
  return move(team, best.machine, mine, `${here} is not ready`);
}

function move(team, machine, mine, reason) {
  return {
    action: "move",
    machine,
    to: team.byMachine[machine].id,
    cancel: mine.filter((r) => r.status === "queued" || r.status === "dispatched").map((r) => r.id),
    reason,
  };
}

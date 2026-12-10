// Moves issues between an agent's twins so work runs on a machine that is up.
// Dry run by default; meant to run every minute on an always-on host.
//   node fork/gemeos/router.mjs            print decisions
//   node fork/gemeos/router.mjs --apply    act on them
//   --verbose   also print why an issue stays
import { buildTeams, decide, indexTeams, isActiveRun, list, loadConfig, makeCli } from "./lib.mjs";

const apply = process.argv.includes("--apply");
const verbose = process.argv.includes("--verbose");
const config = loadConfig();
const cli = makeCli(config);
const key = config.router.affinity_key;
const neverRoute = config.router.never_route ?? [];
const disabled = new Set(config.router.disabled_machines ?? []);

const runtimes = list(cli(["runtime", "list"]), "runtimes");
const agents = list(cli(["agent", "list"]), "agents");
const teams = buildTeams(agents, runtimes, config);
const index = indexTeams(teams);

// A machine is ready when every runtime it has is online and it is not disabled
// (disable a machine whose doctor check fails).
const ready = new Set();
for (const [machine, m] of Object.entries(config.machines)) {
  const mine = runtimes.filter((r) => r.daemon_id === m.daemon_id);
  if (mine.length && mine.every((r) => r.status === "online") && !disabled.has(machine)) ready.add(machine);
}

const issues = [];
for (let offset = 0; ; offset += 100) {
  const page = list(cli(["issue", "list", "--limit", "100", "--offset", String(offset)]), "issues");
  issues.push(...page);
  if (page.length < 100) break;
}
const routed = issues.filter((i) => i.assignee_type === "agent" && index.has(i.assignee_id) && !neverRoute.includes(i.status));

// Runs per routed issue, and active runs per agent across them (the load).
const runsOf = new Map();
const load = {};
for (const issue of routed) {
  const runs = list(cli(["issue", "runs", issue.id]), "runs");
  runsOf.set(issue.id, runs);
  for (const r of runs) if (isActiveRun(r)) load[r.agent_id] = (load[r.agent_id] ?? 0) + 1;
}

console.log(`ready: ${[...ready].join(", ") || "none"} | routed issues: ${routed.length}${apply ? "" : " | dry run"}`);
for (const issue of routed) {
  const member = index.get(issue.assignee_id);
  const affinity = issue.metadata?.[key] ?? null;
  const d = decide({
    issue, runs: runsOf.get(issue.id), affinity, member, team: teams[member.team], ready, load, blocked: neverRoute,
  });
  const label = `${issue.identifier} [${issue.status}] ${member.team}@${member.machine}`;
  if (d.action === "keep") {
    if (d.pin && apply) cli(["issue", "metadata", "set", issue.id, "--key", key, "--value", d.pin], { json: false });
    if (d.pin) console.log(`  ${label}: pin ${d.pin}`);
    else if (verbose) console.log(`  ${label}: stays (${d.reason})`);
    continue;
  }
  console.log(`→ ${label} → ${d.machine} (${d.reason})${d.cancel.length ? ` cancel ${d.cancel.length} queued` : ""}`);
  if (!apply) continue;
  for (const run of d.cancel) cli(["issue", "cancel-task", run, "--issue", issue.id]);
  cli(["issue", "update", issue.id, "--assignee-id", d.to]);
  cli(["issue", "metadata", "set", issue.id, "--key", key, "--value", d.machine], { json: false });
  load[d.to] = (load[d.to] ?? 0) + 1;
}

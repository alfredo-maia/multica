// Keeps each agent's twins identical to it. Dry run by default.
//   node fork/gemeos/sync.mjs                  report differences
//   node fork/gemeos/sync.mjs --apply          copy portable settings, skills and workspace MCP servers
//   node fork/gemeos/sync.mjs --apply --with-secrets   also custom_env and mcp_config (never printed)
//   node fork/gemeos/sync.mjs --create         also create missing twins (implies --apply)
//   --only a,b   limit to these canonical agents
import { createHash } from "node:crypto";
import {
  buildTeams, diffAgent, list, loadConfig, makeCli, twinEnv, twinName, updateArgs,
} from "./lib.mjs";

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const only = argv.includes("--only") ? argv[argv.indexOf("--only") + 1].split(",") : null;
const create = flag("--create");
const apply = flag("--apply") || create;
const withSecrets = flag("--with-secrets");

const config = loadConfig();
const cli = makeCli(config);
const hash = (v) => createHash("sha256").update(JSON.stringify(v ?? null)).digest("hex").slice(0, 12);

const runtimes = list(cli(["runtime", "list"]), "runtimes");
let agents = list(cli(["agent", "list"]), "agents");
const full = new Map();
const getAgent = (id) => {
  if (!full.has(id)) full.set(id, cli(["agent", "get", id]));
  return full.get(id);
};
const mcpServers = (id) => list(cli(["agent", "mcp", "list", id]), "servers", "items").map((s) => s.id).sort();
const envOf = (id) => cli(["agent", "env", "get", id]).custom_env ?? {};

let pending = 0;
let missingTwins = 0;
const say = (...parts) => console.log(...parts);

if (create) {
  let teams = buildTeams(agents, runtimes, config);
  for (const [name, team] of Object.entries(teams)) {
    if (config.no_twins.includes(name) || (only && !only.includes(name))) continue;
    const source = getAgent(team.canonical.id);
    const provider = runtimes.find((r) => r.id === source.runtime_id)?.provider;
    for (const [machine, m] of Object.entries(config.machines)) {
      if (team.byMachine[machine]) continue;
      const runtime = runtimes.find((r) => r.daemon_id === m.daemon_id && r.provider === provider);
      if (!runtime) {
        say(`! ${name}: ${machine} has no ${provider} runtime — skipped`);
        continue;
      }
      const copy = cli([
        "agent", "copy", source.id,
        "--name", twinName(name, machine, config.separator),
        "--runtime-id", runtime.id,
        "--model", source.model ?? "",
        "--max-concurrent-tasks", String(source.max_concurrent_tasks ?? 1),
      ]);
      say(`+ ${copy.name} on ${runtime.custom_name || runtime.name}`);
    }
  }
  agents = list(cli(["agent", "list"]), "agents");
}

const teams = buildTeams(agents, runtimes, config);
for (const [name, team] of Object.entries(teams)) {
  if (only && !only.includes(name)) continue;
  for (const p of team.problems) say(`! ${p}`);
  if (config.no_twins.includes(name)) continue;
  const missing = Object.keys(config.machines).filter((m) => !team.byMachine[m]);
  const provider = runtimes.find((r) => r.id === team.canonical.runtime_id)?.provider;
  if (missing.length) {
    missingTwins += missing.length;
    const cannot = missing.filter((m) => !runtimes.some((r) => r.daemon_id === config.machines[m].daemon_id && r.provider === provider));
    say(`~ ${name} (${provider}): no twin on ${missing.join(", ")}${cannot.length ? ` — no ${provider} runtime on ${cannot.join(", ")}` : ""}`);
  }

  const source = getAgent(team.canonical.id);
  const sourceMcp = mcpServers(source.id);
  const sourceEnv = withSecrets ? envOf(source.id) : null;

  for (const [machine, twin0] of Object.entries(team.byMachine)) {
    if (twin0.id === source.id) continue;
    const twin = getAgent(twin0.id);
    const changes = diffAgent(source, twin);
    const twinMcp = mcpServers(twin.id);
    const addMcp = sourceMcp.filter((s) => !twinMcp.includes(s));
    const removeMcp = twinMcp.filter((s) => !sourceMcp.includes(s));
    const secrets = [];
    let wantEnv;
    if (withSecrets) {
      wantEnv = twinEnv(sourceEnv, twin.id);
      if (hash(wantEnv) !== hash(envOf(twin.id))) secrets.push("custom_env");
      if (hash(source.mcp_config) !== hash(twin.mcp_config)) secrets.push("mcp_config");
    }
    const all = [...changes, ...(addMcp.length || removeMcp.length ? ["workspace_mcp"] : []), ...secrets];
    if (!all.length) continue;
    pending += 1;
    say(`${apply ? "=" : "≠"} ${twin.name}: ${all.join(", ")}`);
    if (!apply) continue;

    const fields = changes.filter((c) => c !== "skills");
    if (fields.length) cli(["agent", "update", twin.id, ...updateArgs(source, fields)]);
    if (changes.includes("skills")) {
      const ids = (source.skills ?? []).map((s) => s.id ?? s);
      cli(["agent", "skills", "set", twin.id, "--skill-ids", ids.join(",")]);
    }
    for (const s of addMcp) cli(["agent", "mcp", "add", twin.id, s], { json: false });
    for (const s of removeMcp) cli(["agent", "mcp", "remove", twin.id, s], { json: false });
    if (secrets.includes("custom_env")) {
      cli(["agent", "env", "set", twin.id, "--custom-env-stdin"], { input: JSON.stringify(wantEnv) });
    }
    if (secrets.includes("mcp_config")) {
      cli(["agent", "update", twin.id, "--mcp-config-stdin"], { input: JSON.stringify(source.mcp_config ?? null) });
    }
  }
}

say(pending === 0 ? "existing twins in sync" : apply ? `${pending} twin(s) updated` : `${pending} twin(s) differ — run with --apply`);
if (missingTwins) say(`${missingTwins} twin(s) missing — run with --create`);
if (!apply && (pending || missingTwins)) process.exitCode = 1;

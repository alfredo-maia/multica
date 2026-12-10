// Read-only checks that this machine can run twins. Exit code 1 when a check fails.
//   node fork/gemeos/doctor.mjs
// Optional "doctor" block in the config:
//   { "repos_dir": "~/multica-repos/social", "hosts": ["host:port", ...], "providers": ["claude", "codex", "cursor-agent"] }
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { connect } from "node:net";
import { homedir, hostname, platform } from "node:os";
import { join } from "node:path";
import { list, loadConfig, makeCli } from "./lib.mjs";

const config = loadConfig();
const opts = config.doctor ?? {};
const home = homedir();
const expand = (p) => p.replace(/^~(?=$|[\\/])/, home);
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
// Commands are fixed literals; on Windows a shell is needed to find .cmd shims.
const run = (cmd, args) => {
  const r = platform() === "win32"
    ? spawnSync([cmd, ...args].join(" "), { encoding: "utf8", shell: true, timeout: 30000 })
    : spawnSync(cmd, args, { encoding: "utf8", timeout: 30000 });
  if (r.status !== 0) return null;
  return (r.stdout || r.stderr).trim();
};

console.log(`machine: ${hostname()}`);

// Daemon identity: one UUID per machine, matching the config.
const ids = new Set();
for (const dir of [join(home, ".multica"), ...(() => {
  const p = join(home, ".multica", "profiles");
  return existsSync(p) ? readdirSync(p).map((d) => join(p, d)) : [];
})()]) {
  const f = join(dir, "daemon.id");
  if (existsSync(f)) ids.add(readFileSync(f, "utf8").trim());
}
const entry = Object.entries(config.machines).find(([, m]) => m.daemon_id && ids.has(m.daemon_id));
check("daemon id", ids.size > 0 && Boolean(entry), entry ? `${entry[0]} (${entry[1].daemon_id})` : `found ${[...ids].join(", ") || "none"}, not in config`);

if (entry) {
  const others = Object.entries(config.machines).filter(([k, m]) => k !== entry[0] && m.daemon_id === entry[1].daemon_id);
  check("daemon id is unique", others.length === 0, others.map(([k]) => k).join(", "));
  try {
    const runtimes = list(makeCli(config)(["runtime", "list"]), "runtimes").filter((r) => r.daemon_id === entry[1].daemon_id);
    check("runtimes online", runtimes.length > 0 && runtimes.every((r) => r.status === "online"),
      runtimes.map((r) => `${r.provider}:${r.status}`).join(" "));
  } catch (e) {
    check("multica CLI", false, e.message.split("\n")[0]);
  }
}

for (const cli of opts.providers ?? ["claude", "codex", "cursor-agent"]) {
  const v = run(cli, ["--version"]);
  check(`${cli} installed`, Boolean(v), v?.split("\n")[0]);
}
for (const [cli, args] of [["node", ["--version"]], ["git", ["--version"]], ["java", ["-version"]]]) {
  const v = run(cli, args);
  check(cli, v !== null, v?.split("\n")[0]);
}
check("gh auth", run("gh", ["auth", "status"]) !== null);
if (platform() === "win32") check("git core.longpaths", run("git", ["config", "--global", "core.longpaths"]) === "true");

// Sankhya libs, from ~/.gradle/gradle.properties (snkLibsDir) or SNK_LIBS.
const props = join(home, ".gradle", "gradle.properties");
const libs = process.env.SNK_LIBS
  ?? (existsSync(props) ? readFileSync(props, "utf8").match(/^\s*snkLibsDir\s*=\s*(.+)$/m)?.[1].trim() : undefined);
const libsOk = libs && existsSync(join(libs, "ejb")) && existsSync(join(libs, "lib"));
check("snkLibsDir", Boolean(libsOk), libs
  ? `${libs} (${libsOk ? readdirSync(join(libs, "lib")).length + " jars in lib" : "ejb/ or lib/ missing"})`
  : `set snkLibsDir in ${props}`);

if (opts.repos_dir) {
  const dir = expand(opts.repos_dir);
  const repos = existsSync(dir) ? readdirSync(dir).filter((d) => existsSync(join(dir, d, ".git"))) : [];
  check("agent clones", repos.length > 0, `${dir}: ${repos.join(", ") || "none"}`);
  for (const r of repos) {
    const dirty = run("git", ["-C", join(dir, r), "status", "--porcelain"]);
    check(`  ${r} clean`, dirty === "", dirty ? `${dirty.split("\n").length} changed` : "");
  }
}

const reach = (target) => new Promise((resolve) => {
  const [host, port] = target.split(":");
  const socket = connect({ host, port: Number(port), timeout: 4000 });
  const done = (ok) => { socket.destroy(); resolve(ok); };
  socket.once("connect", () => done(true)).once("timeout", () => done(false)).once("error", () => done(false));
});
for (const target of opts.hosts ?? []) check(`reach ${target}`, await reach(target));

console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exitCode = failed ? 1 : 0;

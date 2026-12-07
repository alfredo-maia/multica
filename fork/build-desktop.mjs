// Builds the "Multica PDCA" .deb. Run from anywhere: node fork/build-desktop.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../apps/desktop/", import.meta.url));
const run = (...args) => execFileSync("pnpm", args, { cwd, stdio: "inherit" });

// The daemon is the official app's: this one carries no CLI.
rmSync(`${cwd}resources/bin`, { recursive: true, force: true });
rmSync(`${cwd}out`, { recursive: true, force: true });
rmSync(`${cwd}dist/fork`, { recursive: true, force: true });
run("exec", "node", "scripts/bundle-voice-engine.mjs", "--required");
run("exec", "electron-vite", "build", "--config", "electron.vite.fork.config.ts");

// A renamed official module would bring the real one back without an error.
const main = readdirSync(`${cwd}out/main`, { recursive: true })
  .filter((file) => file.endsWith(".js"))
  .map((file) => readFileSync(`${cwd}out/main/${file}`, "utf8"))
  .join("\n");
for (const text of ["quitAndInstall", "desktop_prefs.json", "daemon:start-log-stream"]) {
  if (main.includes(text)) throw new Error(`official daemon or updater code in the build: ${text}`);
}
if (!main.includes("Multica PDCA")) throw new Error("the fork's identity is not in the build");

run("exec", "electron-builder", "--config", "scripts/electron-builder.fork.mjs", "--linux", "deb", "--x64", "--publish", "never");

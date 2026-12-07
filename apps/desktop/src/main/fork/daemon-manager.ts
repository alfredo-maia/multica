import "./identity";
import { ipcMain, type BrowserWindow } from "electron";
import { hostname } from "os";
import type { DaemonPrefs, DaemonStatus, LocalRuntimeProbe } from "../../shared/daemon-types";
import { probeProfileHealth } from "../daemon-port";
import { deriveProfileName } from "../daemon-profile";
import type { FocusEnvironmentResult } from "../environment-focus";
import type { DaemonInstallPrep } from "../update-install-gate";

// Replaces ../daemon-manager in this app (electron.vite.fork.config.ts). The
// official app owns the daemon that runs the agents, and both would use the
// same profile. This one only reads /health: it never starts, stops or
// restarts the daemon, runs the CLI, or writes to ~/.multica.

const POLL_INTERVAL_MS = 5_000;
const HEALTH_TIMEOUT_MS = 2_000;
const READ_ONLY = "Os agentes deste PC são controlados pelo app oficial do Multica.";

interface Health {
  status?: string;
  profile?: string;
  pid?: number;
  uptime?: string;
  daemon_id?: string;
  device_name?: string;
  server_url?: string;
  agents?: string[];
  workspaces?: unknown[];
}

let profile: string | null = null;

async function healthAt(port: number): Promise<Health | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    return res.ok ? ((await res.json()) as Health) : null;
  } catch {
    return null;
  }
}

async function readStatus(): Promise<DaemonStatus> {
  if (!profile) return { state: "stopped" };
  const name = profile;
  const health = await probeProfileHealth(name, healthAt);
  if (health?.status === "starting") return { state: "starting", profile: name };
  if (health?.status !== "running") return { state: "stopped", profile: name };
  return {
    state: "running",
    pid: health.pid,
    uptime: health.uptime,
    daemonId: health.daemon_id,
    deviceName: health.device_name,
    agents: health.agents ?? [],
    workspaceCount: Array.isArray(health.workspaces) ? health.workspaces.length : 0,
    profile: name,
    serverUrl: health.server_url,
    // Disables the start and stop switches.
    externallyManaged: true,
  };
}

export function setupDaemonManager(
  _mainWindow: () => BrowserWindow | null,
  statusWindows: () => readonly BrowserWindow[] = () => [],
): void {
  const refused = () => ({ success: false, error: READ_ONLY });
  const prefs = (): DaemonPrefs => ({ autoStart: false, autoStop: false });

  ipcMain.handle("daemon:set-target-api-url", (_event, url: string) => {
    profile = url ? deriveProfileName(url) : null;
  });
  ipcMain.handle("daemon:get-status", readStatus);
  ipcMain.handle("daemon:get-host-name", () => hostname());
  ipcMain.handle("daemon:is-cli-installed", () => true);
  ipcMain.handle("daemon:get-prefs", prefs);
  ipcMain.handle("daemon:set-prefs", prefs);
  ipcMain.handle("daemon:probe-runtimes", (): LocalRuntimeProbe => ({ probeResult: "error" }));
  ipcMain.handle("daemon:focus-environment", (): FocusEnvironmentResult => ({ ok: false, reason: "unavailable" }));
  for (const channel of ["start", "stop", "restart", "reauthenticate", "open-log-file"]) {
    ipcMain.handle(`daemon:${channel}`, refused);
  }
  for (const channel of ["sync-token", "clear-token", "auto-start", "retry-install"]) {
    ipcMain.handle(`daemon:${channel}`, () => undefined);
  }

  setInterval(() => {
    void readStatus().then((status) => {
      for (const window of statusWindows()) {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send("daemon:status", status);
      }
    });
  }, POLL_INTERVAL_MS).unref?.();
}

// Only the official updater calls these.
export async function prepareDaemonForUpdateInstall(): Promise<DaemonInstallPrep> {
  throw new Error(READ_ONLY);
}
export function resumeDaemonAfterAbortedUpdateInstall(): void {}

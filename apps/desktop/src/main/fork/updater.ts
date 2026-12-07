import "./identity";
import { app, ipcMain } from "electron";
import type { ManualUpdateCheckResult, UpdaterDownloadState, UpdaterPreferences } from "../../shared/updater-types";

// Replaces ../updater in this app (electron.vite.fork.config.ts): an official
// update would install the app without PDCA. New versions come as a new .deb.

export function createElectronBusyInstallPrompt(..._args: unknown[]): () => Promise<boolean> {
  return async () => false;
}

export function setupAutoUpdater(..._args: unknown[]): void {
  const off = (): UpdaterPreferences => ({ automaticUpdates: false });
  const idle: UpdaterDownloadState = { status: "idle" };
  ipcMain.handle("updater:get-download-state", () => idle);
  ipcMain.handle("updater:download", () => undefined);
  ipcMain.handle("updater:install", () => undefined);
  ipcMain.handle("updater:get-preferences", off);
  ipcMain.handle("updater:set-automatic-updates", off);
  ipcMain.handle("updater:check", (): ManualUpdateCheckResult => ({
    ok: true,
    currentVersion: app.getVersion(),
    latestVersion: app.getVersion(),
    available: false,
    downloadState: idle,
  }));
}

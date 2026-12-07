// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  calls: [] as unknown[][],
}));
vi.mock("electron", () => ({
  app: {
    setName: (...args: unknown[]) => electron.calls.push(["setName", ...args]),
    setPath: (...args: unknown[]) => electron.calls.push(["setPath", ...args]),
    setAsDefaultProtocolClient: (...args: unknown[]) => electron.calls.push(["protocol", ...args]),
    getPath: () => "/config",
    getVersion: () => "1.0.0",
  },
  ipcMain: { handle: (channel: string, run: (...args: unknown[]) => unknown) => electron.handlers.set(channel, run) },
}));
const spawned = vi.hoisted(() => vi.fn());
vi.mock("child_process", () => ({ execFile: spawned, spawn: spawned, default: { execFile: spawned, spawn: spawned } }));

const call = (channel: string, ...args: unknown[]) => electron.handlers.get(channel)!({}, ...args);

describe("Multica PDCA main process", () => {
  beforeAll(async () => {
    const { setupDaemonManager } = await import("./daemon-manager");
    const { setupAutoUpdater } = await import("./updater");
    setupDaemonManager(() => null);
    setupAutoUpdater();
  });

  it("keeps its own identity and leaves multica:// alone", async () => {
    const { app } = await import("electron");
    app.setName("Multica");
    app.setAsDefaultProtocolClient("multica");
    expect(electron.calls).toEqual([["setName", "Multica PDCA"], ["setPath", "userData", "/config/Multica PDCA"]]);
  });

  it("answers every daemon and updater request of the official preload", () => {
    const preload = readFileSync(resolve("src/preload/index.ts"), "utf8");
    const channels = [...preload.matchAll(/invoke\(\s*"((?:daemon|updater):[^"]+)"/g)].map((match) => match[1]!);
    expect(channels.length).toBeGreaterThan(15);
    expect(channels.filter((channel) => !electron.handlers.has(channel))).toEqual([]);
  });

  it("refuses to control the daemon", async () => {
    for (const command of ["start", "stop", "restart", "reauthenticate"]) {
      expect(await call(`daemon:${command}`)).toMatchObject({ success: false });
    }
    for (const command of ["sync-token", "clear-token", "auto-start", "retry-install"]) await call(`daemon:${command}`);
    expect(spawned).not.toHaveBeenCalled();
  });

  it("reads the daemon's status without offering to control it", async () => {
    const health = { status: "running", profile: "desktop-example.com", pid: 7, agents: ["claude"] };
    const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(health));
    await call("daemon:set-target-api-url", "https://example.com");
    expect(await call("daemon:get-status")).toMatchObject({ state: "running", pid: 7, externallyManaged: true });
    fetched.mockRejectedValue(new Error("refused"));
    expect(await call("daemon:get-status")).toEqual({ state: "stopped", profile: "desktop-example.com" });
    fetched.mockRestore();
  });

  it("never finds an update", async () => {
    expect(await call("updater:check")).toMatchObject({ ok: true, available: false });
    expect(await call("updater:set-automatic-updates", true)).toEqual({ automaticUpdates: false });
  });
});

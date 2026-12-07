import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdcaSeenRecorder } from "./pdca-seen-recorder";

const route = vi.hoisted(() => ({ pathname: "", search: "" }));
vi.mock("@multica/core/auth", () => ({ useAuthStore: { getState: () => ({ user: { id: "me" } }) } }));
vi.mock("@multica/core/paths", () => ({
  useCurrentWorkspace: () => ({ id: "ws" }),
  useWorkspacePaths: () => ({ issues: () => "/acme/issues", inbox: () => "/acme/inbox" }),
}));
vi.mock("../navigation", () => ({
  useNavigation: () => ({ pathname: route.pathname, searchParams: new URLSearchParams(route.search) }),
}));

const seen = () => Object.keys(JSON.parse(localStorage.getItem("multica_pdca_seen:me:ws") ?? "{}"));
function visit(pathname: string, ms: number, search = "") {
  Object.assign(route, { pathname, search });
  const { unmount } = render(<PdcaSeenRecorder />);
  vi.advanceTimersByTime(ms);
  unmount();
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("PdcaSeenRecorder", () => {
  it("reads an issue left open for a second, not one passed through", () => {
    visit("/acme/issues/T-1", 900);
    expect(seen()).toEqual([]);
    visit("/acme/issues/T-1", 1_100);
    expect(seen()).toEqual(["T-1"]);
  });

  it("reads the issue selected in the Inbox, and nothing on other pages", () => {
    visit("/acme/issues", 2_000);
    visit("/acme/projects/T-9", 2_000);
    visit("/acme/inbox", 2_000);
    expect(seen()).toEqual([]);
    visit("/acme/inbox", 2_000, "issue=T-2");
    expect(seen()).toEqual(["T-2"]);
  });

  it("reads nothing while the window is hidden", () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    visit("/acme/issues/T-1", 15_000);
    expect(seen()).toEqual([]);
  });

  it("survives a damaged record", () => {
    localStorage.setItem("multica_pdca_seen:me:ws", "{broken");
    visit("/acme/issues/T-1", 2_000);
    expect(seen()).toEqual(["T-1"]);
  });
});

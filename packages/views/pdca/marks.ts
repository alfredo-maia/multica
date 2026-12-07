import { useCallback, useEffect, useState } from "react";
import { useAuthStore } from "@multica/core/auth";
import { defaultStorage } from "@multica/core/platform";
import type { Mark, Reading } from "./model";

// Personal and kept in this browser. They add to the server's unread marks,
// which cover only agent results on issues the member is subscribed to.

type Marks = Record<string, Mark>;
/** Issue id or identifier, as the route named it, to when it was last on screen. */
type Seen = Record<string, number>;

const KEEP_MS = 90 * 86_400_000;
const SEEN_EVERY_MS = 10_000;
const OPENED_MS = 1_000;
const READINGS: readonly string[] = ["unread", "read", "answered"];

const marksKey = (wsId: string, userId: string) => `multica_pdca_marks:${userId}:${wsId}`;
const seenKey = (wsId: string, userId: string) => `multica_pdca_seen:${userId}:${wsId}`;

function load<T>(key: string, valid: (value: unknown) => value is T): Record<string, T> {
  try {
    const raw: unknown = JSON.parse(defaultStorage.getItem(key) ?? "{}");
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, T] => valid(entry[1])));
  } catch {
    return {};
  }
}

function isMark(value: unknown): value is Mark {
  const mark = value as Partial<Mark> | null;
  return typeof mark?.at === "number" && READINGS.includes(mark.reading ?? "");
}
const isTime = (value: unknown): value is number => typeof value === "number";

function read(wsId: string, userId: string): { marks: Marks; seen: Seen } {
  return { marks: load(marksKey(wsId, userId), isMark), seen: load(seenKey(wsId, userId), isTime) };
}

export function useMarks(wsId: string, userId: string) {
  const owner = `${userId}:${wsId}`;
  const [state, setState] = useState(() => ({ owner, ...read(wsId, userId) }));
  if (state.owner !== owner) setState({ owner, ...read(wsId, userId) });

  // Issues read and marks made in other tabs.
  useEffect(() => {
    const refresh = () => setState({ owner, ...read(wsId, userId) });
    // The issue just left writes its last moment after this page first reads.
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [owner, wsId, userId]);

  const mark = useCallback(
    (issueId: string, reading: Reading, stoppedAt: number) => {
      const at = Math.max(Date.now(), stoppedAt);
      const { marks, seen } = read(wsId, userId);
      marks[issueId] = { reading, at };
      for (const [id, old] of Object.entries(marks)) if (at - old.at > KEEP_MS) delete marks[id];
      defaultStorage.setItem(marksKey(wsId, userId), JSON.stringify(marks));
      setState({ owner, marks, seen });
    },
    [owner, wsId, userId],
  );
  return { marks: state.marks, seen: state.seen, mark };
}

/** Records the issue on screen for as long as the window is visible. */
export function useRecordSeen(wsId: string, issueRef: string | null) {
  useEffect(() => {
    if (!wsId || !issueRef) return;
    const record = () => {
      const userId = useAuthStore.getState().user?.id;
      if (!userId || document.visibilityState !== "visible") return;
      const now = Date.now();
      const seen = load(seenKey(wsId, userId), isTime);
      seen[issueRef] = now;
      for (const [ref, at] of Object.entries(seen)) if (now - at > KEEP_MS) delete seen[ref];
      defaultStorage.setItem(seenKey(wsId, userId), JSON.stringify(seen));
    };
    // Passing through an issue on the way to another is not reading it.
    let timer: ReturnType<typeof setInterval> | undefined;
    const opened = setTimeout(() => {
      record();
      timer = setInterval(record, SEEN_EVERY_MS);
    }, OPENED_MS);
    return () => {
      clearTimeout(opened);
      if (timer === undefined) return;
      clearInterval(timer);
      record();
    };
  }, [wsId, issueRef]);
}

import { useCallback, useState } from "react";
import { defaultStorage } from "@multica/core/platform";
import type { Mark, Reading } from "./model";

// Marks are personal and stay in this browser: nothing is written to the issue.

type Marks = Record<string, Mark>;
const KEEP_MS = 90 * 86_400_000;
const READINGS: readonly string[] = ["unread", "read", "answered"];

function load(key: string): Marks {
  try {
    const raw: unknown = JSON.parse(defaultStorage.getItem(key) ?? "{}");
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(
      Object.entries(raw as Record<string, Partial<Mark> | null>).filter(
        ([, mark]) => typeof mark?.at === "number" && READINGS.includes(mark.reading ?? ""),
      ),
    ) as Marks;
  } catch {
    return {};
  }
}

export function useMarks(wsId: string, userId: string) {
  const key = `multica_pdca_marks:${userId}:${wsId}`;
  const [state, setState] = useState(() => ({ key, marks: load(key) }));
  if (state.key !== key) setState({ key, marks: load(key) });

  const mark = useCallback(
    (issueId: string, reading: Reading, stoppedAt: number) => {
      // Read again so another tab's marks are kept.
      const at = Math.max(Date.now(), stoppedAt);
      const marks: Marks = { ...load(key), [issueId]: { reading, at } };
      for (const [id, old] of Object.entries(marks)) if (at - old.at > KEEP_MS) delete marks[id];
      defaultStorage.setItem(key, JSON.stringify(marks));
      setState({ key, marks });
    },
    [key],
  );
  return { marks: state.marks, mark };
}

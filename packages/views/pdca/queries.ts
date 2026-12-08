import { queryOptions } from "@tanstack/react-query";
import { api } from "@multica/core/api";
import type { Issue } from "@multica/core/types";
import { historyOf, runSpans, trackedSince, type History } from "./model";

const PAGE = 100;
const PARALLEL = 4;

// Keys stay outside `issueKeys`: cache updaters there expect their own shapes.
export function openIssuesOptions(wsId: string) {
  return queryOptions({
    queryKey: ["pdca", wsId, "issues"] as const,
    queryFn: async () => {
      const byId = new Map<string, Issue>();
      for (let offset = 0; ; ) {
        const page = await api.listIssues({
          status_categories: ["unstarted", "started"],
          limit: PAGE,
          offset,
          sort_by: "created_at",
          sort_direction: "asc",
        });
        for (const issue of page.issues) byId.set(issue.id, issue);
        offset += page.issues.length;
        if (page.issues.length === 0 || offset >= page.total) break;
      }
      return [...byId.values()];
    },
    enabled: wsId.length > 0,
    staleTime: 0,
    refetchInterval: 30_000,
  });
}

let active = 0;
const queue: Array<() => void> = [];

/** One history per issue, a few at a time. */
async function limited<T>(run: () => Promise<T>): Promise<T> {
  if (active >= PARALLEL) await new Promise<void>((resolve) => queue.push(resolve));
  else active++;
  try {
    return await run();
  } finally {
    const next = queue.shift();
    if (next) next();
    else active--;
  }
}

/** Read again only when something happened on the issue or an agent started or stopped. */
export function historyOptions(wsId: string, issue: Issue, running: boolean, userId: string) {
  return queryOptions({
    queryKey: ["pdca", wsId, "history", issue.id, issue.status, issue.updated_at, issue.last_activity_at, running, userId] as const,
    queryFn: () =>
      limited(async (): Promise<History> => {
        const history = historyOf(await api.listTimeline(issue.id));
        // Optional: without it only this browser knows what was read.
        const subscribers = history.agentStop ? await api.listIssueSubscribers(issue.id).catch(() => []) : [];
        // Optional too: without the runs only the comments count as activity.
        const runs = history.agentStop || running ? await api.listTasksByIssue(issue.id, false, { view: "timeline" }).catch(() => []) : [];
        return { ...history, work: [...(history.work ?? []), ...runSpans(runs)], tracked: trackedSince(subscribers, userId) };
      }),
    staleTime: Infinity,
    // Keep this issue's old history on screen while the new one loads.
    placeholderData: (previous: History | undefined, query: { queryKey: readonly unknown[] } | undefined) =>
      query?.queryKey[3] === issue.id ? previous : undefined,
  });
}

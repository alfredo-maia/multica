"use client";

import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { agentTaskSnapshotOptions } from "@multica/core/agents";
import { useAuthStore } from "@multica/core/auth";
import { useWorkspaceId } from "@multica/core/hooks";
import { issueUnreadOptions, useMarkIssueRead, useMarkIssueUnread } from "@multica/core/issues/unread";
import { issueRouteRef, useWorkspacePaths } from "@multica/core/paths";
import { Button } from "@multica/ui/components/ui/button";
import { Bug, ChartGantt, CodeXml, Hourglass, ListTodo, type IconComponent } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { ActorAvatar } from "../common/actor-avatar";
import { useLocale } from "../i18n";
import { useStatusLabel } from "../issues/utils/status-label";
import { PAGE_GUTTER, PageHeader } from "../layout/page-header";
import { AppLink, useNavigation } from "../navigation";
import { useRestoredScrollRef, useRestoredViewState, useViewStateWriter } from "../platform/scroll-restoration";
import { pdcaCopy } from "./copy";
import { useMarks } from "./marks";
import {
  GROUPS,
  PHASES,
  READINGS,
  buildRow,
  formatSpan,
  groupRows,
  runningIssueIds,
  totals,
  type Phase,
  type Reading,
  type Row,
} from "./model";
import { ProjectFilter, useProjectFilter } from "./project-filter";
import { historyOptions, openIssuesOptions } from "./queries";

const DAY_MS = 86_400_000;
const RANGES = [1, 7, 30] as const;
const LEGEND = ["P", "D", "C", "A"] as const;
const ICON: Record<(typeof LEGEND)[number], { icon: IconComponent; color: string }> = {
  P: { icon: ListTodo, color: "text-muted-foreground" },
  D: { icon: CodeXml, color: "text-warning" },
  C: { icon: Bug, color: "text-info" },
  A: { icon: Hourglass, color: "text-destructive" },
};
const TICKS = 6;
const COLUMNS = "grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-3 lg:grid-cols-[20rem_13.5rem_minmax(0,1fr)_4rem_4rem]";
// Over the empty second column: buttons cannot sit inside the row's link.
const READING = "flex gap-0.5 pl-3 lg:absolute lg:top-1/2 lg:left-[21.25rem] lg:w-[13.5rem] lg:-translate-y-1/2 lg:pl-0";

const BADGE: Record<Phase, string> = {
  P: "bg-muted text-muted-foreground",
  D: "bg-warning/15 text-warning",
  C: "bg-info/15 text-info",
  A: "bg-destructive/15 text-destructive",
  none: "bg-muted text-muted-foreground",
};
const BAR: Record<Phase, string> = {
  P: "bg-muted-foreground/25",
  D: "bg-warning/70",
  C: "bg-info/60",
  A: "bg-destructive/60",
  none: "bg-muted-foreground/25",
};

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function PdcaPage() {
  const locale = useLocale();
  const copy = pdcaCopy(locale);
  const wsId = useWorkspaceId();
  const now = useNow(30_000);
  // The app unmounts a tab that is not in front; coming back must look the same.
  const savedDays = useRestoredViewState("pdca-days");
  const savedPhase = useRestoredViewState("pdca-phase");
  const saveView = useViewStateWriter();
  const scrollRef = useRestoredScrollRef("pdca");
  const [days, setDays] = useState(() => RANGES.find((value) => String(value) === savedDays) ?? 7);
  const [phase, setPhase] = useState(() => PHASES.find((value) => value === savedPhase) ?? null);
  const chooseDays = (value: (typeof RANGES)[number]) => {
    setDays(value);
    saveView("pdca-days", String(value));
  };
  const choosePhase = (value: Phase | null) => {
    setPhase(value);
    saveView("pdca-phase", value ?? undefined);
  };

  const userId = useAuthStore((s) => s.user?.id) ?? "";
  const issues = useQuery(openIssuesOptions(wsId));
  const { data: tasks } = useQuery(agentTaskSnapshotOptions(wsId));
  const running = useMemo(() => runningIssueIds(tasks ?? []), [tasks]);
  const histories = useQueries({
    queries: (issues.data ?? []).map((issue) => historyOptions(wsId, issue, running.has(issue.id), userId)),
  });
  const { marks, seen, mark } = useMarks(wsId, userId);
  const { data: unread } = useQuery(issueUnreadOptions(wsId));
  const unreadAt = useMemo(
    () => unread && new Map(unread.map((item) => [item.issue_id, Date.parse(item.created_at)])),
    [unread],
  );
  const { mutate: markRead } = useMarkIssueRead(wsId);
  const { mutate: markUnread } = useMarkIssueUnread(wsId);
  const setReading = (row: Row, reading: Reading) => {
    mark(row.issue.id, reading, row.stoppedAt);
    (reading === "unread" ? markUnread : markRead)(row.issue.id);
  };

  const allRows = (issues.data ?? []).map((issue, i) =>
    buildRow(
      issue,
      histories[i]?.data,
      running,
      now,
      marks[issue.id],
      Math.max(seen[issue.id] ?? 0, seen[issue.identifier] ?? 0),
      unreadAt && (unreadAt.get(issue.id) ?? null),
    ),
  );
  const project = useProjectFilter(wsId, userId, allRows);
  const { rows } = project;
  const groups = groupRows(phase ? rows.filter((row) => row.phase === phase) : rows);
  const historyFailed = histories.some((history) => history.isError);
  const from = now - days * DAY_MS;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ChartGantt className="size-4 shrink-0 text-muted-foreground" />
          <h1 className="sr-only text-body font-medium sm:not-sr-only sm:shrink-0">{copy.title}</h1>
          <span className="hidden min-w-0 items-center gap-3 truncate text-caption text-muted-foreground md:flex">
            {"("}
            {LEGEND.map((value) => {
              const { icon: Icon, color } = ICON[value];
              return (
                <span key={value} className="flex shrink-0 items-center gap-1">
                  <Icon aria-hidden className={cn("size-3.5", color)} />
                  {`${value} = ${copy.phase[value]}`}
                </span>
              );
            })}
            {")"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <ProjectFilter
            wsId={wsId}
            value={project.value}
            rows={allRows}
            waiting={groupRows(allRows).waiting}
            onSelect={project.select}
          />
          {RANGES.map((value) => (
            <Button
              key={value}
              size="sm"
              variant={value === days ? "secondary" : "ghost"}
              aria-pressed={value === days}
              onClick={() => chooseDays(value)}
            >
              {copy.range[value]}
            </Button>
          ))}
        </div>
      </PageHeader>

      <div className={cn("flex shrink-0 flex-wrap gap-2 py-3", PAGE_GUTTER)}>
        {PHASES.map((value) => {
          const count = rows.filter((row) => row.phase === value).length;
          if (value === "none" && count === 0 && phase !== "none") return null;
          return (
            <Button
              key={value}
              size="sm"
              variant={value === phase ? "secondary" : "outline"}
              aria-pressed={value === phase}
              onClick={() => choosePhase(value === phase ? null : value)}
            >
              <PhaseBadge phase={value} />
              {copy.phase[value]}
              <span className="tabular-nums text-muted-foreground" data-testid={`pdca-count-${value}`}>
                {count}
              </span>
            </Button>
          );
        })}
      </div>

      <ul
        aria-label={copy.legendTitle}
        className={cn("flex shrink-0 flex-wrap gap-x-5 gap-y-1 pb-3 text-caption text-muted-foreground", PAGE_GUTTER)}
      >
        {LEGEND.map((value) => (
          <li key={value} className="flex items-center gap-2">
            <span aria-hidden className={cn("h-3 w-6 shrink-0 rounded-sm", BAR[value])} />
            {copy.legend[value]}
          </li>
        ))}
      </ul>

      {issues.isError && (
        <div role="alert" className={cn("flex items-center gap-3 pb-3 text-body text-destructive", PAGE_GUTTER)}>
          {copy.failed}
          <Button size="sm" variant="outline" onClick={() => void issues.refetch()}>
            {copy.retry}
          </Button>
        </div>
      )}
      {historyFailed && (
        <div role="alert" className={cn("flex items-center gap-3 pb-3 text-caption text-warning", PAGE_GUTTER)}>
          {copy.historyFailed}
          <Button
            size="sm"
            variant="outline"
            onClick={() => histories.forEach((history) => history.isError && void history.refetch())}
          >
            {copy.retry}
          </Button>
        </div>
      )}

      <div ref={scrollRef} data-tab-scroll-root="pdca" className={cn("min-h-0 flex-1 overflow-y-auto pb-6", PAGE_GUTTER)}>
        {issues.isPending && <p className="py-8 text-body text-muted-foreground">{copy.loading}</p>}
        {issues.data?.length === 0 && <p className="py-8 text-body text-muted-foreground">{copy.empty}</p>}
        {allRows.length > 0 && rows.length === 0 && (
          <p className="py-8 text-body text-muted-foreground">{copy.emptyProject}</p>
        )}
        {rows.length > 0 && (
          <div className={cn(COLUMNS, "sticky top-0 z-10 h-8 border-b bg-background px-2 text-caption text-muted-foreground")}>
            <span>{copy.issue}</span>
            <span className="hidden lg:block">{copy.readingTitle}</span>
            <Axis from={from} now={now} days={days} locale={locale} label={copy.history} nowLabel={copy.now} />
            <span className="hidden text-right lg:block">{copy.doing}</span>
            <span className="text-right">{copy.waiting}</span>
          </div>
        )}
        {GROUPS.map((group) =>
          groups[group].length === 0 ? null : (
            <section key={group} aria-label={copy.group[group]} className="pt-4">
              <h2 className="px-2 pb-1 text-caption font-medium text-muted-foreground">
                {`${copy.group[group]} (${groups[group].length})`}
              </h2>
              <ol>
                {groups[group].map((row, i) => (
                  <IssueRow key={row.issue.id} row={row} place={group === "waiting" ? i + 1 : null} from={from} now={now}
                    onMark={group === "waiting" || group === "answered" ? (reading) => setReading(row, reading) : undefined} />
                ))}
              </ol>
            </section>
          ),
        )}
      </div>
    </div>
  );
}

function PhaseBadge({ phase }: { phase: Phase }) {
  return (
    <span className={cn("flex size-5 shrink-0 items-center justify-center rounded text-micro font-semibold", BADGE[phase])}>
      {phase === "none" ? "?" : phase}
    </span>
  );
}

/** Now is on the left, next to the buttons; the past goes right. */
function Axis({ from, now, days, locale, label, nowLabel }: {
  from: number;
  now: number;
  days: number;
  locale: string;
  label: string;
  nowLabel: string;
}) {
  const format = new Intl.DateTimeFormat(
    locale,
    days === 1 ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" },
  );
  return (
    <span role="img" aria-label={label} className="hidden justify-between tabular-nums lg:flex">
      <span>{nowLabel}</span>
      {Array.from({ length: TICKS }, (_, i) => (
        <span key={i} className={cn(i % 2 === 0 && "max-xl:hidden")}>{format.format(now - ((now - from) * (i + 1)) / TICKS)}</span>
      ))}
    </span>
  );
}

function IssueRow({ row, place, from, now, onMark }: {
  row: Row;
  place: number | null;
  from: number;
  now: number;
  /** Only for stopped issues: the others have nothing to answer. */
  onMark?: (reading: Reading) => void;
}) {
  const locale = useLocale();
  const copy = pdcaCopy(locale);
  const paths = useWorkspacePaths();
  const { openInNewTab } = useNavigation();
  const label = useStatusLabel(useWorkspaceId());
  const { issue, phase } = row;
  const sum = totals(row.segments, from, now);
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  const activity = row.running ? copy.running : phase === "D" ? copy.idle : null;
  return (
    <li className="relative flex flex-col">
      <AppLink
        href={paths.issueDetail(issueRouteRef(issue))}
        // App only: the issue opens in the next tab, or in the one it already has.
        target={openInNewTab && "_blank"}
        newTabTitle={issue.identifier}
        className={cn(COLUMNS, "min-h-12 min-w-0 rounded-md px-2 py-1.5 outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring")}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="w-5 shrink-0 text-right text-caption font-semibold tabular-nums">{place}</span>
          <PhaseBadge phase={phase} />
          {issue.assignee_type && issue.assignee_id ? (
            <ActorAvatar actorType={issue.assignee_type} actorId={issue.assignee_id} size="sm" profileLink={false} />
          ) : (
            <span className="size-5 shrink-0" />
          )}
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-body", onMark && row.reading === "unread" && "font-semibold")}>{issue.title}</span>
            <span className="block truncate text-caption text-muted-foreground">
              {[issue.identifier, label(issue.status), row.exact ? formatSpan(now - row.since) : "…", activity]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </span>
        <span className="hidden lg:block" />
        <span className="relative hidden h-6 overflow-hidden lg:block">
          {row.segments
            .filter((segment) => segment.end > from)
            .map((segment) => {
              const start = Math.max(segment.start, from);
              return (
                <span
                  key={segment.start}
                  title={`${label(segment.status)} · ${time.format(segment.start)} → ${segment.end >= now ? copy.now : time.format(segment.end)} (${formatSpan(segment.end - segment.start)})`}
                  className={cn("@container absolute inset-y-0.5 flex min-w-0.5 items-center justify-center overflow-hidden rounded-sm border-r border-background", BAR[segment.phase])}
                  style={{
                    left: `${((now - segment.end) / (now - from)) * 100}%`,
                    width: `${((segment.end - start) / (now - from)) * 100}%`,
                  }}
                >
                  {/* Only where the longest label ("23h59") fits. */}
                  <span className="hidden text-micro font-medium whitespace-nowrap text-foreground tabular-nums @min-[2.25rem]:block">
                    {formatSpan(segment.end - segment.start)}
                  </span>
                </span>
              );
            })}
        </span>
        <span className="hidden text-right text-caption tabular-nums lg:block">{sum.doing ? formatSpan(sum.doing) : "–"}</span>
        <span className="text-right text-caption tabular-nums">{sum.waiting ? formatSpan(sum.waiting) : "–"}</span>
      </AppLink>
      {onMark && (
        <div role="group" aria-label={`${issue.identifier}: ${copy.readingTitle}`} className={READING}>
          {READINGS.map((reading) => (
            <Button
              key={reading}
              size="xs"
              variant={reading === row.reading ? "secondary" : "ghost"}
              aria-pressed={reading === row.reading}
              className={cn(reading !== row.reading && "text-muted-foreground")}
              onClick={() => onMark(reading)}
            >
              {copy.reading[reading]}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

import { useIssueStatuses } from "@multica/core/issue-statuses/hooks";
import { paletteColor } from "@multica/core/appearance";
import type { IssueWorkflow, IssueWorkflowStep } from "@multica/core/types";
import { Button } from "@multica/ui/components/ui/button";
import { ArrowRight } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { ActorAvatar } from "../common/actor-avatar";
import { useLocale } from "../i18n";
import { StatusIcon } from "../issues/components/status-icon";
import { useStatusLabel } from "../issues/utils/status-label";
import { PAGE_GUTTER } from "../layout/page-header";
import { useStepHandlerLabel } from "../workflows/step-handler";
import { pdcaCopy } from "./copy";
import type { Row } from "./model";
import { OUTSIDE, stageOf } from "./pipeline";

/** Bars in the colour of each status's icon. */
const BAR: Record<string, string> = {
  backlog: "text-status-backlog bg-current/20",
  todo: "text-status-todo bg-current/45",
  in_progress: "text-status-in-progress bg-current/70",
  in_review: "text-status-in-review bg-current/70",
  blocked: "text-status-blocked bg-current/60",
  done: "text-status-done bg-current/60",
  cancelled: "text-status-cancelled bg-current/20",
};

export function useStageBar(wsId: string) {
  const { colorOf } = useIssueStatuses(wsId);
  return (status: string): { className: string; color?: string } => {
    const color = colorOf(status);
    return BAR[status] ? { className: BAR[status] } : color ? { className: "bg-current/70", color: paletteColor(color) } : { className: "bg-muted-foreground/25" };
  };
}

export function StageIcon({ wsId, status, className }: { wsId: string; status: string; className?: string }) {
  const { categoryOf, colorOf, iconOf } = useIssueStatuses(wsId);
  return <StatusIcon status={status} category={categoryOf(status)} color={colorOf(status)} icon={iconOf(status)} className={className} />;
}

/** The workflow as Multica draws it, with the open issues on each column. A column filters the page. */
export function PipelineStrip({ wsId, workflow, rows, stage, onStage }: {
  wsId: string;
  workflow: IssueWorkflow;
  rows: readonly Row[];
  stage: string | null;
  onStage: (stage: string | null) => void;
}) {
  const copy = pdcaCopy(useLocale());
  const label = useStatusLabel(wsId);
  const handlerLabel = useStepHandlerLabel(null);
  const { categoryOf } = useIssueStatuses(wsId);
  const count = (key: string) => rows.filter((row) => stageOf(workflow, row.issue.status) === key).length;
  const path = workflow.steps.filter((step) => step.status_key !== "blocked" && categoryOf(step.status_key) !== "closed");
  const blocked = workflow.steps.find((step) => step.status_key === "blocked");

  const chip = (key: string, step?: IssueWorkflowStep) => {
    const handler = handlerLabel(step);
    const { type, id } = step?.handler ?? { type: "none" };
    return (
      <Button
        size="sm"
        variant={key === stage ? "secondary" : "outline"}
        aria-pressed={key === stage}
        onClick={() => onStage(key === stage ? null : key)}
      >
        {step && <StageIcon wsId={wsId} status={key} className="size-3.5" />}
        {step ? label(key) : copy.outside}
        {handler && (
          <span className="inline-flex max-w-40 items-center gap-1 text-caption font-normal text-muted-foreground [--avatar-slot-size:14px]">
            {(type === "agent" || type === "squad" || type === "member") && id && (
              <ActorAvatar actorType={type} actorId={id} size="xs" profileLink={false} />
            )}
            <span className="truncate">{handler}</span>
          </span>
        )}
        <span className="tabular-nums text-muted-foreground" data-testid={`pdca-stage-${key}`}>
          {count(key)}
        </span>
      </Button>
    );
  };

  return (
    <div role="group" aria-label={workflow.name} className={cn("flex shrink-0 flex-wrap items-center gap-x-1 gap-y-2 py-3", PAGE_GUTTER)}>
      {path.map((step, i) => (
        <span key={step.status_key} className="inline-flex items-center gap-1">
          {i > 0 && <ArrowRight aria-hidden className="size-3 text-faint-foreground" />}
          {/* The page lists open issues only: the end of the path has none to filter. */}
          {categoryOf(step.status_key) === "done" ? (
            <span className="inline-flex items-center gap-1.5 px-2 text-caption text-muted-foreground">
              <StageIcon wsId={wsId} status={step.status_key} className="size-3.5" />
              {label(step.status_key)}
            </span>
          ) : (
            chip(step.status_key, step)
          )}
        </span>
      ))}
      {blocked && <span className="ml-3">{chip("blocked", blocked)}</span>}
      {(count(OUTSIDE) > 0 || stage === OUTSIDE) && <span className="ml-1">{chip(OUTSIDE)}</span>}
    </div>
  );
}

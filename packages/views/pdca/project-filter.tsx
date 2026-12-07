import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { defaultStorage } from "@multica/core/platform";
import { projectListOptions } from "@multica/core/projects/queries";
import { Button } from "@multica/ui/components/ui/button";
import { ChevronDown, FolderKanban } from "@multica/ui/icons";
import { useLocale } from "../i18n";
import { PickerEmpty, PickerItem, PropertyPicker } from "../issues/components/pickers/property-picker";
import { ProjectIcon } from "../projects/components/project-icon";
import { pdcaCopy } from "./copy";
import type { Row } from "./model";

const ALL = "";
const NO_PROJECT = "none";
const projectOf = (row: Row) => row.issue.project_id ?? NO_PROJECT;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The project on screen, remembered per person and workspace. */
export function useProjectFilter(wsId: string, userId: string, rows: readonly Row[]) {
  const key = `multica_pdca_project:${userId}:${wsId}`;
  const [state, setState] = useState(() => ({ key, value: defaultStorage.getItem(key) ?? ALL }));
  if (state.key !== key) setState({ key, value: defaultStorage.getItem(key) ?? ALL });

  const { data: projects } = useQuery(projectListOptions(wsId));
  const used = new Set(rows.map(projectOf));
  // A deleted project would leave the page empty with no way to see why.
  const gone =
    state.value !== NO_PROJECT && !used.has(state.value) && projects && !projects.some((project) => project.id === state.value);
  const value = gone ? ALL : state.value;
  return {
    value,
    rows: value === ALL ? rows : rows.filter((row) => projectOf(row) === value),
    select: (next: string) => {
      defaultStorage.setItem(key, next);
      setState({ key, value: next });
    },
  };
}

export function ProjectFilter({ wsId, value, rows, waiting, onSelect }: {
  wsId: string;
  value: string;
  /** Every open issue: only their projects are offered. */
  rows: readonly Row[];
  /** The person's queue, counted per project. */
  waiting: readonly Row[];
  onSelect: (value: string) => void;
}) {
  const locale = useLocale();
  const copy = pdcaCopy(locale);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { data: projects = [] } = useQuery(projectListOptions(wsId));

  const ids = new Set(rows.map(projectOf));
  if (value !== ALL) ids.add(value);
  const options = [...ids]
    .map((id) => {
      const project = projects.find((item) => item.id === id);
      return { id, project, title: id === NO_PROJECT ? copy.noProject : (project?.title ?? copy.project) };
    })
    .sort((a, b) => Number(a.id === NO_PROJECT) - Number(b.id === NO_PROJECT) || a.title.localeCompare(b.title, locale));
  const current = options.find((option) => option.id === value);
  const found = options.filter((option) => plain(option.title).includes(plain(query.trim())));
  const queued = (id: string) => (id === ALL ? waiting : waiting.filter((row) => projectOf(row) === id)).length;
  const icon = (project: (typeof options)[number]["project"]) =>
    project ? <ProjectIcon project={project} size="sm" /> : <FolderKanban className="size-3.5 shrink-0 text-muted-foreground" />;
  const choose = (id: string) => {
    onSelect(id);
    setOpen(false);
  };
  const count = (id: string) =>
    queued(id) > 0 && (
      <span className="ml-auto shrink-0 text-caption text-muted-foreground tabular-nums">{copy.queued(queued(id))}</span>
    );

  return (
    <PropertyPicker
      open={open}
      onOpenChange={setOpen}
      width="w-72"
      searchable
      searchPlaceholder={copy.searchProject}
      onSearchChange={setQuery}
      triggerRender={
        <Button
          size="sm"
          variant={value === ALL ? "outline" : "secondary"}
          aria-label={`${copy.project}: ${current?.title ?? copy.allProjects}`}
          className="max-w-32 min-w-0 sm:max-w-64"
        />
      }
      trigger={
        <>
          {icon(current?.project)}
          <span className="truncate">{current?.title ?? copy.allProjects}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </>
      }
    >
      <PickerItem emptyValue selected={value === ALL} onClick={() => choose(ALL)}>
        {icon(undefined)}
        <span className="truncate">{copy.allProjects}</span>
        {count(ALL)}
      </PickerItem>
      {found.map(({ id, project, title }) => (
        <PickerItem key={id} selected={id === value} truncationTooltip={title} onClick={() => choose(id)}>
          {icon(project)}
          <span className="truncate">{title}</span>
          {count(id)}
        </PickerItem>
      ))}
      {found.length === 0 && query.trim() !== "" && <PickerEmpty />}
    </PropertyPicker>
  );
}

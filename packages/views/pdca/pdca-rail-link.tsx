"use client";

import { useWorkspacePaths } from "@multica/core/paths";
import { ChartGantt } from "@multica/ui/icons";
import { useLocale } from "../i18n";
import { AppLink, useNavigation } from "../navigation";
import { pdcaCopy } from "./copy";

/**
 * App rail entry, below the sortable spaces and styled like them. PDCA is not
 * a registered space: its route belongs to none, so the page gets the full
 * width, and the path is derived here instead of joining `paths.ts`, whose
 * routes must also be in the page and icon registries.
 */
export function PdcaRailLink() {
  const paths = useWorkspacePaths();
  const href = paths.issues().replace(/issues$/, "pdca");
  const { pathname, openInNewTab } = useNavigation();
  const { title } = pdcaCopy(useLocale());
  return (
    <AppLink
      href={href}
      // App only: back to the PDCA tab, without replacing the issue on screen.
      target={openInNewTab && "_blank"}
      newTabTitle={title}
      draggable={false}
      aria-current={pathname === href ? "page" : undefined}
      className="mt-0.5 flex size-12 shrink-0 flex-col items-center justify-center gap-1 rounded-rail-item text-rail-item transition-colors outline-none hover:bg-rail-item-hover hover:text-rail-item-active-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring aria-[current=page]:bg-rail-item-active aria-[current=page]:font-medium aria-[current=page]:text-rail-item-active-foreground"
    >
      <ChartGantt className="size-5" />
      <span className="text-micro leading-[14px]">{title}</span>
    </AppLink>
  );
}

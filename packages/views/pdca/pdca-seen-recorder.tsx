"use client";

import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { useNavigation } from "../navigation";
import { useRecordSeen } from "./marks";

/** Mounted on every page, phones included: notices an issue read on its own page or in the Inbox. */
export function PdcaSeenRecorder() {
  const paths = useWorkspacePaths();
  const { pathname, searchParams } = useNavigation();
  const onIssue = pathname.startsWith(`${paths.issues()}/`);
  const issueRef = onIssue
    ? (pathname.slice(paths.issues().length + 1).split("/")[0] ?? null)
    : pathname === paths.inbox()
      ? (searchParams?.get("issue") ?? null)
      : null;
  useRecordSeen(useCurrentWorkspace()?.id ?? "", issueRef);
  return null;
}

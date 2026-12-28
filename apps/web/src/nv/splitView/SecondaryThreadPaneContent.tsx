import { useAtomValue } from "@effect/atom-react";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T } from "gt-react";

import ChatView from "~/components/ChatView";
import { PoppedOutThreadState } from "~/components/ThreadPopoutHost";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import { useQuietThreadShell } from "~/state/entities";
import { environmentUnreachableAtom } from "~/state/presentation";
import { useEnvironmentShellStatus } from "~/state/shell";
import { environmentThreadShells, useEnvironmentThread } from "~/state/threads";
import { useThreadPopout } from "~/threadPopoutStore";
import { isThreadRouteSnapshotAuthoritative, resolveThreadRouteRenderState } from "~/threadRoutes";

export function SecondaryThreadPaneContent({
  threadRef,
  onClose,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
}) {
  const shell = useQuietThreadShell(threadRef);
  const poppedOut = useThreadPopout(threadRef) !== undefined;
  const shellStatus = useEnvironmentShellStatus(threadRef.environmentId);
  const environmentUnreachable = useAtomValue(environmentUnreachableAtom(threadRef.environmentId));
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(shellStatus);
  const unlistedDetail = useEnvironmentThread(
    shell === null ? threadRef.environmentId : null,
    shell === null ? threadRef.threadId : null,
  );
  const hiddenByTagFilter = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom).has(
    threadKey(threadRef),
  );
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete,
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail: unlistedDetail,
    draftThreadExists: false,
    environmentUnreachable,
  });

  if (poppedOut) {
    return <PoppedOutThreadState threadRef={threadRef} />;
  }
  if (renderState === "unreachable") {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>
            <T>Thread unavailable</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>This thread is on an environment this app is not connected to.</T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={onClose}>
            <T>Close split pane</T>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  if (hiddenByTagFilter || renderState === "missing" || renderState === "failed") {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>
            <T>Thread unavailable</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>This thread was archived, deleted, or could not be loaded.</T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={onClose}>
            <T>Close split pane</T>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  if (renderState === "ready" || (renderState === "loading" && shell !== null)) {
    return (
      <ChatView
        environmentId={threadRef.environmentId}
        threadId={threadRef.threadId}
        routeKind="server"
        reserveTitleBarControlInset={false}
      />
    );
  }
  return <div className="flex flex-1 bg-background" />;
}

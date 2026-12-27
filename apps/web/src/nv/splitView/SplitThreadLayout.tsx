import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type NavigateOptions, RouterContextProvider, useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowLeftRightIcon, Maximize2Icon, XIcon } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import ChatView from "~/components/ChatView";
import { PoppedOutThreadState } from "~/components/ThreadPopoutHost";
import { BackgroundThreadContext, HiddenThreadContext } from "~/components/chat/backgroundThread";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { ComposerHandleContext, useComposerHandleContext } from "~/composerHandleContext";
import { cn } from "~/lib/utils";
import type { AppRouter } from "~/router";
import { registerCommands } from "~/shortcuts/dispatcher";
import { useQuietThreadShell } from "~/state/entities";
import { environmentUnreachableAtom } from "~/state/presentation";
import { useEnvironmentShellStatus } from "~/state/shell";
import { environmentThreadShells, useEnvironmentThread } from "~/state/threads";
import { useThreadPopout } from "~/threadPopoutStore";
import {
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
  type ThreadRouteTarget,
} from "~/threadRoutes";
import {
  promoteSecondaryWithRouter,
  readSplitFallbackCandidates,
  swapSplitViewWithRouter,
} from "./splitViewCommands";
import {
  clampSplitRatio,
  isSameSplitThreadRef,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  type SplitPaneSide,
  useSplitViewStore,
} from "./splitViewStore";
import { afterPaint } from "../tabs/tabSwitchMotion";
import { focusComposerInPane } from "./focusComposerInPane";
import { paneShowingPage } from "./splitPaneFocus";
import { useSplitPanes } from "./useSplitPanes";

const RESERVED_TOP_SEGMENTS = new Set([
  "draft",
  "settings",
  "usage",
  "workflows",
  "issues",
  "pull-requests",
  "projects",
  "threads",
  "linked",
  "new",
  "welcome",
  "pair",
  "connect",
  "connect-agent",
  "approve-agent",
  "guest",
]);

function parseServerThreadPathname(pathname: string): ScopedThreadRef | null {
  const parts = pathname.replace(/\/$/, "").split("/");
  if (parts.length !== 3 || parts[0] !== "") return null;
  const [, rawEnv, rawThread] = parts;
  if (!rawEnv || !rawThread || RESERVED_TOP_SEGMENTS.has(rawEnv)) return null;
  try {
    return scopeThreadRef(
      EnvironmentId.make(decodeURIComponent(rawEnv)),
      ThreadId.make(decodeURIComponent(rawThread)),
    );
  } catch {
    return null;
  }
}

function createSplitPaneRouter(router: AppRouter): AppRouter {
  const navigate = (options: NavigateOptions) => {
    const location = router.buildLocation(options);
    const targetRef = parseServerThreadPathname(location.pathname);
    if (targetRef !== null) {
      const primaryRef = parseServerThreadPathname(router.state.location.pathname);
      if (isSameSplitThreadRef(targetRef, primaryRef)) {
        useSplitViewStore.getState().focusPane("primary");
      } else {
        useSplitViewStore.getState().openSecondary(targetRef, primaryRef);
      }
      return Promise.resolve();
    }
    return router.navigate(options);
  };
  return Object.create(router, { navigate: { value: navigate } });
}

function SecondaryThreadPaneContent({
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

export function SplitThreadLayout({
  primaryTarget,
  background,
  children,
  renderSecondaryPane,
}: {
  readonly primaryTarget: ThreadRouteTarget;
  readonly background: boolean;
  readonly children: ReactNode;
  /** Test seam so layout browser tests can exercise split behavior without bootstrapping a server. */
  readonly renderSecondaryPane?: (threadRef: ScopedThreadRef, onClose: () => void) => ReactNode;
}) {
  const gt = useGT();
  const router = useRouter();
  const parentComposerHandle = useComposerHandleContext();
  const ratio = useSplitViewStore((state) => state.ratio);
  const focusedPane = useSplitViewStore((state) => state.focusedPane);
  const focusPane = useSplitViewStore((state) => state.focusPane);
  const setRatio = useSplitViewStore((state) => state.setRatio);
  const resetRatio = useSplitViewStore((state) => state.resetRatio);
  const closeSecondary = useSplitViewStore((state) => state.closeSecondary);

  const primaryRef = primaryTarget.kind === "server" ? primaryTarget.threadRef : null;
  const primaryRefLatest = useRef<ScopedThreadRef | null>(primaryRef);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps latest primary thread ref readable from long-lived keyboard and router callbacks
  useLayoutEffect(() => {
    primaryRefLatest.current = primaryRef;
  }, [primaryRef]);

  const [splitPaneRouter] = useState(() => createSplitPaneRouter(router));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const {
    containerWidth,
    canSplit,
    secondary: effectiveSecondary,
  } = useSplitPanes(containerRef, primaryRef);
  // Fitting the left thread and drawing the right one take a while, so an empty pane first opens
  // over the left one, which costs next to nothing.
  const [drawnSecondary, setDrawnSecondary] = useState(effectiveSecondary);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- waits for the browser to show the empty pane; a deferred value draws the thread twice, because its stores change meanwhile
  useEffect(() => afterPaint(() => setDrawnSecondary(effectiveSecondary)), [effectiveSecondary]);
  // A thread takes focus when it is drawn, so one that opens beside the focused pane starts inert.
  const [settledSecondary, setSettledSecondary] = useState(effectiveSecondary);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- waits for the drawn thread's own mount effects, which ask for focus
  useEffect(() => afterPaint(() => setSettledSecondary(drawnSecondary)), [drawnSecondary]);
  const secondaryContent = isSameSplitThreadRef(drawnSecondary, primaryRef) ? null : drawnSecondary;
  const [dragging, setDragging] = useState(false);
  const splitVisible = effectiveSecondary !== null && drawnSecondary !== null;
  const effectiveRatio = clampSplitRatio(ratio, canSplit ? containerWidth : undefined);
  const effectiveFocusedPane: SplitPaneSide = splitVisible ? focusedPane : "primary";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers global split-view keyboard shortcuts for the active main window
  useEffect(() => {
    if (background) return;
    return registerCommands({
      "splitView.toggle": (event) => {
        event.preventDefault();
        event.stopPropagation();
        useSplitViewStore
          .getState()
          .toggleSplit(primaryRefLatest.current, readSplitFallbackCandidates());
      },
      "splitView.swap": (event) => {
        if (useSplitViewStore.getState().secondaryThread === null) return false;
        event.preventDefault();
        event.stopPropagation();
        swapSplitViewWithRouter(router, primaryRefLatest.current);
      },
      "splitView.close": (event) => {
        if (useSplitViewStore.getState().secondaryThread === null) return false;
        event.preventDefault();
        event.stopPropagation();
        useSplitViewStore.getState().closeSecondary();
      },
      "splitView.focusOther": (event) => {
        if (useSplitViewStore.getState().secondaryThread === null) return false;
        event.preventDefault();
        event.stopPropagation();
        useSplitViewStore.getState().focusOtherPane();
        const nextSide = useSplitViewStore.getState().focusedPane;
        requestAnimationFrame(() => focusComposerInPane(containerRef.current, nextSide));
      },
    });
  }, [background, router]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a page in the desktop app is drawn outside its pane, so a press in it only reaches the document
  useEffect(() => {
    if (!splitVisible) return;
    const focusPaneOfPage = (event: PointerEvent) => {
      const side = paneShowingPage(containerRef.current, event.target);
      if (side !== null) focusPane(side);
    };
    document.addEventListener("pointerdown", focusPaneOfPage);
    return () => document.removeEventListener("pointerdown", focusPaneOfPage);
  }, [focusPane, splitVisible]);

  const handleDividerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const handleDividerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const nextRatio = (event.clientX - rect.left) / rect.width;
    setRatio(nextRatio, rect.width);
  };

  const handleDividerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  const handleDividerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.05;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setRatio(effectiveRatio - step, containerWidth);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setRatio(effectiveRatio + step, containerWidth);
    } else if (event.key === "Home") {
      event.preventDefault();
      setRatio(MIN_SPLIT_RATIO, containerWidth);
    } else if (event.key === "End") {
      event.preventDefault();
      setRatio(MAX_SPLIT_RATIO, containerWidth);
    } else if (event.key === "Enter") {
      event.preventDefault();
      resetRatio();
    }
  };

  const handleSwap = () => {
    swapSplitViewWithRouter(router, primaryRef);
  };

  const handlePromote = () => {
    promoteSecondaryWithRouter(router);
  };

  const primaryBackground = background || (splitVisible && effectiveFocusedPane !== "primary");
  const secondaryBackground = background || effectiveFocusedPane !== "secondary";

  return (
    <div
      ref={containerRef}
      data-nv-split-container={splitVisible ? "split" : "single"}
      className={cn(
        "relative flex h-full w-full min-h-0 min-w-0 flex-1 overflow-hidden",
        dragging && "select-none",
      )}
    >
      <div
        data-nv-split-pane={splitVisible ? "primary" : undefined}
        data-nv-split-focused={
          splitVisible ? (effectiveFocusedPane === "primary" ? "true" : "false") : undefined
        }
        tabIndex={splitVisible ? -1 : undefined}
        style={splitVisible ? { width: `${effectiveRatio * 100}%`, flex: "none" } : undefined}
        onPointerDownCapture={splitVisible ? () => focusPane("primary") : undefined}
        onFocusCapture={splitVisible ? () => focusPane("primary") : undefined}
        className={cn(
          "relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden outline-hidden",
          !splitVisible && "flex-1",
        )}
      >
        {splitVisible ? (
          <span
            aria-hidden
            data-nv-split-focus-bar
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 z-50 h-0.5 transition-opacity",
              effectiveFocusedPane === "primary" ? "bg-primary opacity-100" : "opacity-0",
            )}
          />
        ) : null}
        <ComposerHandleContext
          value={!splitVisible || effectiveFocusedPane === "primary" ? parentComposerHandle : null}
        >
          <BackgroundThreadContext value={primaryBackground}>
            <HiddenThreadContext value={background}>{children}</HiddenThreadContext>
          </BackgroundThreadContext>
        </ComposerHandleContext>
      </div>

      {effectiveSecondary !== null ? (
        <>
          {splitVisible ? (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={gt`Resize split view`}
              aria-valuenow={Math.round(effectiveRatio * 100)}
              aria-valuemin={Math.round(MIN_SPLIT_RATIO * 100)}
              aria-valuemax={Math.round(MAX_SPLIT_RATIO * 100)}
              tabIndex={0}
              data-nv-split-divider
              data-dragging={dragging ? "true" : "false"}
              onPointerDown={handleDividerPointerDown}
              onPointerMove={handleDividerPointerMove}
              onPointerUp={handleDividerPointerUp}
              onPointerCancel={handleDividerPointerUp}
              onDoubleClick={resetRatio}
              onKeyDown={handleDividerKeyDown}
              className="group relative z-40 flex w-px shrink-0 cursor-col-resize items-center justify-center bg-border outline-hidden focus-visible:bg-primary"
            >
              <span
                aria-hidden
                className="absolute inset-y-0 -inset-x-1.5 transition-colors group-hover:bg-primary/20 group-data-[dragging=true]:bg-primary/30"
              />
            </div>
          ) : null}

          <div
            data-nv-split-pane="secondary"
            data-nv-split-focused={effectiveFocusedPane === "secondary" ? "true" : "false"}
            tabIndex={-1}
            onPointerDownCapture={() => focusPane("secondary")}
            onFocusCapture={() => focusPane("secondary")}
            style={splitVisible ? undefined : { width: `${(1 - effectiveRatio) * 100}%` }}
            className={cn(
              "flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background outline-hidden transition-[opacity,scale] duration-200 ease-out motion-reduce:transition-none starting:scale-[0.98] starting:opacity-0",
              splitVisible
                ? "relative flex-1"
                : "absolute inset-y-0 right-0 z-50 border-l border-border",
            )}
          >
            <span
              aria-hidden
              data-nv-split-focus-bar
              className={cn(
                "pointer-events-none absolute inset-x-0 top-0 z-50 h-0.5 transition-opacity",
                effectiveFocusedPane === "secondary" ? "bg-primary opacity-100" : "opacity-0",
              )}
            />
            <div
              data-nv-split-pane-controls
              className="pointer-events-auto absolute top-[var(--workspace-controls-top)] right-[var(--workspace-controls-right)] z-50 flex h-[var(--workspace-topbar-height)] items-center gap-0.5 [-webkit-app-region:no-drag]"
            >
              <span aria-hidden className="mr-1 h-3.5 w-px bg-border" />
              <SharedTooltipTrigger
                render={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Swap split panes`}
                    onClick={handleSwap}
                  />
                }
                label={gt`Swap split panes`}
              >
                <ArrowLeftRightIcon className="size-3.5" aria-hidden />
              </SharedTooltipTrigger>
              <SharedTooltipTrigger
                render={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Move to main pane`}
                    onClick={handlePromote}
                  />
                }
                label={gt`Move to main pane`}
              >
                <Maximize2Icon className="size-3.5" aria-hidden />
              </SharedTooltipTrigger>
              <SharedTooltipTrigger
                render={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Close split pane`}
                    onClick={closeSecondary}
                  />
                }
                label={gt`Close split pane`}
              >
                <XIcon className="size-3.5" aria-hidden />
              </SharedTooltipTrigger>
            </div>
            <RouterContextProvider router={splitPaneRouter}>
              <ComposerHandleContext
                value={effectiveFocusedPane === "secondary" ? parentComposerHandle : null}
              >
                <BackgroundThreadContext value={secondaryBackground}>
                  <HiddenThreadContext value={background}>
                    {secondaryContent ? (
                      <div
                        inert={focusedPane === "primary" && settledSecondary !== drawnSecondary}
                        className="flex min-h-0 flex-1 flex-col transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-none starting:translate-x-4 starting:opacity-0"
                      >
                        {renderSecondaryPane ? (
                          renderSecondaryPane(secondaryContent, closeSecondary)
                        ) : (
                          <SecondaryThreadPaneContent
                            threadRef={secondaryContent}
                            onClose={closeSecondary}
                          />
                        )}
                      </div>
                    ) : null}
                  </HiddenThreadContext>
                </BackgroundThreadContext>
              </ComposerHandleContext>
            </RouterContextProvider>
          </div>
        </>
      ) : null}
    </div>
  );
}

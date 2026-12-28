import { RouterContextProvider, useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowLeftRightIcon, Maximize2Icon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { BackgroundThreadContext, HiddenThreadContext } from "~/components/chat/backgroundThread";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { ComposerHandleContext, useComposerHandleContext } from "~/composerHandleContext";
import { cn } from "~/lib/utils";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadRouteTarget } from "~/threadRoutes";
import { afterPaint } from "../tabs/tabSwitchMotion";
import { SecondaryThreadPaneContent } from "./SecondaryThreadPaneContent";
import { SplitResizeHandle } from "./SplitResizeHandle";
import { promoteSecondaryWithRouter, swapSplitViewWithRouter } from "./splitViewCommands";
import {
  clampSplitRatio,
  isSameSplitThreadRef,
  type SplitPaneSide,
  useSplitViewStore,
} from "./splitViewStore";
import { createSplitPaneRouter } from "./splitPaneRouter";
import { paneShowingPage } from "./splitPaneFocus";
import { useSplitPanes } from "./useSplitPanes";
import { useSplitViewShortcuts } from "./useSplitViewShortcuts";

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

  useSplitViewShortcuts({ background, primaryRefLatest, containerRef });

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
            <SplitResizeHandle
              containerRef={containerRef}
              dragging={dragging}
              setDragging={setDragging}
              effectiveRatio={effectiveRatio}
              containerWidth={containerWidth}
            />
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

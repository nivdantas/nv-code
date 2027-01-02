import { sideThreadOpenIntentOf } from "@t3tools/client-runtime/side-thread";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { T, useMessages, Var } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import type { MouseEvent } from "react";

import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
} from "~/components/usage/usagePagePreferences";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { openSideThread } from "~/lib/sideChatPane";
import { cn, isMacPlatform } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatUpcomingTimestamp } from "~/timestampFormat";

import type { StatusMapOutsideItem } from "./statusMap";

type Opener = (event: MouseEvent<HTMLElement>) => void;

/** What a click on an outside fact does; undefined where the app has nowhere to take you. */
export function useOutsideOpener(threadRef: ScopedThreadRef, onComposerFocusRequest: () => void) {
  const navigate = useNavigate();
  const openPrLink = useOpenPrLink(threadRef);
  return (item: StatusMapOutsideItem): Opener | undefined => {
    switch (item.kind) {
      case "approval":
      case "question":
      case "plan":
        return onComposerFocusRequest;
      case "usageLimit":
        return () => {
          saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
          void navigate({ to: "/usage" });
        };
      case "subagentFailed": {
        const { childThreadId } = item;
        if (childThreadId === null) {
          return () => useRightPanelStore.getState().open(threadRef, "subagents");
        }
        return (event) =>
          void openSideThread({
            threadRef: scopeThreadRef(threadRef.environmentId, childThreadId),
            panelRef: threadRef,
            intent: sideThreadOpenIntentOf(event, isMacPlatform(navigator.platform)),
            navigate: (ref) =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(ref),
              }),
          });
      }
      case "pullRequest":
        return (event) => void openPrLink(event, item.url);
      case "runFailed":
      case "rollbackFailed":
        return undefined;
    }
  };
}

/** A failed run stays failed after the limit resets, so the time goes away once it has passed. */
function UsageLimitText({ resetAt }: { readonly resetAt: string | null }) {
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const m = useMessages();
  // The minute is UTC without its "Z".
  const now = Date.parse(`${useNowMinute()}Z`);
  const time =
    resetAt === null || Date.parse(resetAt) <= now
      ? ""
      : formatUpcomingTimestamp(resetAt, timestampFormat, undefined, undefined, m);
  return time === "" ? (
    <T>Usage limit reached</T>
  ) : (
    <T>
      Usage limit reached · resets <Var>{time}</Var>
    </T>
  );
}

/** One fact as a sentence, with a bold "You:" where the next move is the user's. */
export function OutsideText({ item }: { readonly item: StatusMapOutsideItem }) {
  switch (item.kind) {
    case "approval":
      switch (item.request) {
        case "command":
          return (
            <T>
              <strong className="font-semibold">You:</strong> approve shell command
            </T>
          );
        case "file-change":
          return (
            <T>
              <strong className="font-semibold">You:</strong> approve file change
            </T>
          );
        case "file-read":
          return (
            <T>
              <strong className="font-semibold">You:</strong> approve file read
            </T>
          );
        case "permission":
          return (
            <T>
              <strong className="font-semibold">You:</strong> approve permission
            </T>
          );
        case "mcp-elicitation":
          return (
            <T>
              <strong className="font-semibold">You:</strong> approve tool request
            </T>
          );
      }
      break;
    case "question":
      return (
        <T>
          <strong className="font-semibold">You:</strong> answer the agent’s question
        </T>
      );
    case "plan":
      return (
        <T>
          <strong className="font-semibold">You:</strong> review the proposed plan
        </T>
      );
    case "usageLimit":
      return <UsageLimitText resetAt={item.resetAt} />;
    case "runFailed":
      return item.message === null ? (
        <T>Run failed</T>
      ) : (
        <T>
          Run failed: <Var>{<bdi>{item.message}</bdi>}</Var>
        </T>
      );
    case "subagentFailed":
      return item.title === null ? (
        <T>Subagent failed</T>
      ) : (
        <T>
          Subagent failed: <Var>{<bdi dir={textDirection(item.title)}>{item.title}</bdi>}</Var>
        </T>
      );
    case "pullRequest":
      return item.problem === "checks" ? (
        <T>
          PR #<Var>{item.number}</Var>: checks failing
        </T>
      ) : (
        <T>
          PR #<Var>{item.number}</Var>: merge conflicts
        </T>
      );
    case "rollbackFailed":
      return (
        <T>
          Rollback failed: <Var>{<bdi>{item.message}</bdi>}</Var>
        </T>
      );
  }
}

export function isOutsideError(item: StatusMapOutsideItem): boolean {
  return (
    item.kind === "runFailed" ||
    item.kind === "subagentFailed" ||
    item.kind === "pullRequest" ||
    item.kind === "rollbackFailed"
  );
}

export const STATUS_MAP_ROW_CLASS =
  "flex w-full min-w-0 items-center gap-2 px-2.5 text-start text-xs outline-none";

export const STATUS_MAP_BUTTON_CLASS =
  "cursor-pointer rounded-md hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.08]";

/** A fact on its own line: a button when there is somewhere to go, else plain text. */
export function OutsideRow({
  item,
  open,
  more = 0,
}: {
  readonly item: StatusMapOutsideItem;
  readonly open: Opener | undefined;
  /** Facts not shown beside this one. */
  readonly more?: number;
}) {
  const content = (
    <>
      <span
        className={cn(
          "min-w-0 flex-1 wrap-anywhere",
          // Errors can run to pages; the timeline has the whole of it.
          isOutsideError(item) ? "line-clamp-2 text-error-foreground" : "text-foreground/90",
        )}
      >
        <OutsideText item={item} />
      </span>
      {more > 0 ? (
        <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">+{more}</span>
      ) : null}
      {open ? (
        <ChevronRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/60" />
      ) : null}
    </>
  );
  return open ? (
    <button
      type="button"
      className={cn(STATUS_MAP_ROW_CLASS, STATUS_MAP_BUTTON_CLASS, "py-1")}
      onClick={open}
    >
      {content}
    </button>
  ) : (
    <div className={cn(STATUS_MAP_ROW_CLASS, "py-1")}>{content}</div>
  );
}

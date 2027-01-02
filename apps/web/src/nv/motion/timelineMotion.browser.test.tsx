import { type LegendListRef } from "@legendapp/list/react";
import { EnvironmentId, MessageId } from "@t3tools/contracts/baseSchemas";
import { useRef, useState, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { MessagesTimeline } from "~/components/chat/MessagesTimeline";
import { ScrollToEndButton } from "~/components/chat/TimelineOverlays";
import { useTimelineFollow } from "~/components/chat/useTimelineFollow";
import { render, type Screen } from "../../../test/render";
import { createRowGlide } from "./rowGlide";
import { createTimelineMotion } from "./timelineMotion";
import { publishTimelineStatus } from "./timelineStatus";

type TimelineProps = ComponentProps<typeof MessagesTimeline>;
type Entry = TimelineProps["timelineEntries"][number];

const CREATED_AT = "2026-03-17T19:12:28.000Z";
const FIRST = "Alpha one two three.";
const MORE = " bravo charlie delta echo foxtrot golf hotel india.".repeat(6);
const HIGHLIGHTS = ["nv-reveal-0", "nv-reveal-1", "nv-reveal-2", "nv-reveal-3"];

function message(id: string, text: string, role: "user" | "assistant" = "user"): Entry {
  return {
    id: `entry-${id}`,
    kind: "message",
    createdAt: CREATED_AT,
    message: {
      id: MessageId.make(id),
      role,
      text,
      runId: null,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      streaming: role === "assistant",
    },
  };
}

/** A row as the virtual list places it. */
function row(id: string, top: number) {
  const box = document.createElement("div");
  box.style.cssText = `position:absolute;contain:paint;top:${top}px`;
  box.innerHTML = `<div data-timeline-row-id="${id}" style="height:30px">${id}</div>`;
  return box;
}

const conversation = (id: string, reply: string, turns = 0): Entry[] => [
  ...Array.from({ length: turns }, (_, index) => message(`${id}-${index}`, `Question ${index}`)),
  message(`${id}-question`, "Go on"),
  message(`${id}-reply`, reply, "assistant"),
];

const threadKey = (name: string) => `environment-local:${name}-${Math.random()}`;

function Chat({ thread, entries }: { thread: string; entries: Entry[] }) {
  const listRef = useRef<LegendListRef | null>(null);
  const [, setTimelineAnchor] = useState<{
    readonly threadKey: string | null;
    readonly messageId: MessageId | null;
  }>({ threadKey: thread, messageId: null });
  const follow = useTimelineFollow({
    legendListRef: listRef,
    composerTimelineInset: 0,
    routeThreadKey: thread,
    activeThreadKey: thread,
    isServerThread: false,
    detailLoaded: false,
    conversationRows: [],
    workRows: [],
    threadStatus: "live",
    activeActivityRun: null,
    activeRunningTurnId: null,
    timelineEntries: entries,
    timelineAnchorMessageId: null,
    setTimelineAnchor,
  });
  return (
    <div data-chat-column className="relative flex h-80 w-[640px] flex-col">
      <MessagesTimeline
        isWorking
        listRef={listRef}
        latestRun={null}
        turnDiffSummaries={[]}
        runs={[]}
        routeThreadKey={thread}
        displayThreadKey={thread}
        timelineEntries={entries}
        onOpenThread={() => {}}
        onForkFromRun={async () => {}}
        supportsConversationRollback={false}
        onRevertToTurnCount={() => {}}
        isRevertingCheckpoint={false}
        onImageExpand={() => {}}
        activeThreadEnvironmentId={EnvironmentId.make("environment-local")}
        markdownCwd={undefined}
        resolvedTheme="light"
        timestampFormat="locale"
        workspaceRoot={undefined}
        anchorMessageId={null}
        onAnchorReady={() => {}}
        onAnchorSizeChanged={() => {}}
        contentInsetEndAdjustment={0}
        emptyPlaceholderInset={0}
        liveFollowEnabled={follow.timelineLiveFollowEnabled}
        onIsAtEndChange={follow.onIsAtEndChangeStable}
        onViewportAttach={follow.attachTimelineViewport}
      />
      {follow.showScrollToBottom ? (
        <ScrollToEndButton
          summary={null}
          bottom={4}
          onScrollToEnd={() => follow.scrollToEnd(true)}
        />
      ) : null}
    </div>
  );
}

const scrollers = (screen: Screen) => [
  ...screen.container.querySelectorAll<HTMLElement>(".messages-timeline-scroll"),
];
const replyBody = (scroller: HTMLElement) =>
  scroller.querySelector<HTMLElement>('[data-message-role="assistant"] .chat-markdown')!;
const distanceFromEnd = (scroller: HTMLElement) =>
  scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
const ranges = () => HIGHLIGHTS.flatMap((name) => [...(CSS.highlights.get(name) ?? [])] as Range[]);

/** Waits for the replies to be on screen and the timeline to watch them. */
async function ready(screen: Screen, panes = 1) {
  await vi.waitFor(() => {
    expect(scrollers(screen)).toHaveLength(panes);
    for (const scroller of scrollers(screen)) {
      expect(replyBody(scroller)).toBeTruthy();
      expect(scroller.hasAttribute("data-nv-reveal")).toBe(true);
    }
  });
}

describe("timeline motion", () => {
  it("fades the new words of two panes streaming at once", async () => {
    const left = threadKey("left");
    const right = threadKey("right");
    const panes = (reply: string) => (
      <div className="flex">
        <Chat thread={left} entries={conversation("left", reply)} />
        <Chat thread={right} entries={conversation("right", reply)} />
      </div>
    );
    await using screen = await render(panes(FIRST));
    await ready(screen, 2);
    // What was there when the panes opened is not new.
    expect(ranges()).toEqual([]);

    await screen.rerender(panes(FIRST + MORE));

    const bodies = scrollers(screen).map(replyBody);
    const hidden = ranges();
    for (const body of bodies) {
      expect(hidden.some((range) => body.contains(range.startContainer))).toBe(true);
      // The old block fade is off: the highlight alone brings the words in.
      expect(getComputedStyle(body.firstElementChild!).transitionDuration).toBe("0s");
    }
    for (const range of hidden) expect(range.toString()).not.toContain("Alpha");

    await vi.waitFor(() => expect(ranges()).toEqual([]), { timeout: 5_000 });
    for (const body of bodies) expect(body.hasAttribute("data-nv-revealing")).toBe(false);
  });

  it("shows another thread's reply at once after a switch in mid-stream", async () => {
    const first = threadKey("first");
    const second = threadKey("second");
    await using screen = await render(
      <Chat thread={first} entries={conversation("first", FIRST)} />,
    );
    await ready(screen);
    await screen.rerender(<Chat thread={first} entries={conversation("first", FIRST + MORE)} />);
    expect(ranges()).not.toEqual([]);

    const other = conversation("second", `Zulu.${MORE}`);
    await screen.rerender(<Chat thread={second} entries={other} />);

    await vi.waitFor(() => expect(replyBody(scrollers(screen)[0]!).textContent).toContain("Zulu."));
    expect(ranges()).toEqual([]);
    expect(
      screen.container.getAnimations({ subtree: true }).map((animation) => animation.id),
    ).not.toContain("nv-glide");
  });

  it("follows the end smoothly until the reader scrolls away", async () => {
    const thread = threadKey("away");
    const chat = (reply: string) => (
      <Chat thread={thread} entries={conversation("away", reply, 20)} />
    );
    await using screen = await render(chat(FIRST));
    await ready(screen);
    const scroller = scrollers(screen)[0]!;
    await vi.waitFor(() => expect(distanceFromEnd(scroller)).toBeLessThanOrEqual(1));

    const positions = new Set<number>();
    const record = () => positions.add(scroller.scrollTop);
    scroller.addEventListener("scroll", record);
    const long = FIRST + "\n\nMore of the answer.".repeat(6);
    await screen.rerender(chat(long));
    await vi.waitFor(() => {
      expect(replyBody(scroller).textContent).toContain("More of the answer.");
      expect(distanceFromEnd(scroller)).toBeLessThanOrEqual(1);
    });
    scroller.removeEventListener("scroll", record);
    // It travelled there instead of jumping.
    expect(positions.size).toBeGreaterThan(3);

    await userEvent.wheel(page.elementLocator(scroller), { delta: { y: -400 } });
    await expect.element(screen.getByRole("button", { name: "Scroll to end" })).toBeVisible();
    const left = scroller.scrollTop;
    await screen.rerender(chat(long + "\n\nAnd more still.".repeat(8)));
    await vi.waitFor(
      () => {
        expect(distanceFromEnd(scroller)).toBeGreaterThan(100);
        expect(ranges()).toEqual([]);
      },
      { timeout: 5_000 },
    );
    expect(scroller.scrollTop).toBeLessThanOrEqual(left + 1);
  });

  it("moves nothing when reduced motion is on", async () => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await using _motion = {
      [Symbol.asyncDispose]: async () => {
        await cdp().send("Emulation.setEmulatedMedia", { features: [] });
      },
    };
    const thread = threadKey("still");
    const chat = (reply: string) => (
      <Chat thread={thread} entries={conversation("still", reply, 20)} />
    );
    await using screen = await render(chat(FIRST));
    await vi.waitFor(() => expect(replyBody(scrollers(screen)[0]!)).toBeTruthy());
    const scroller = scrollers(screen)[0]!;

    await screen.rerender(chat(FIRST + MORE));

    expect(ranges()).toEqual([]);
    expect(scroller.hasAttribute("data-nv-reveal")).toBe(false);
    expect(Object.hasOwn(scroller, "scrollTo")).toBe(false);
    await vi.waitFor(() => expect(distanceFromEnd(scroller)).toBeLessThanOrEqual(1));
    expect(
      screen.container
        .getAnimations({ subtree: true })
        .map((animation) => animation.id)
        .filter((id) => id.startsWith("nv-")),
    ).toEqual([]);
  });

  it("glides a row another one pushes, and fades in the new one", () => {
    const scroller = document.createElement("div");
    scroller.style.cssText = "position:relative;height:300px;width:300px;overflow:auto";
    const [first, second] = [row("a", 0), row("b", 30)];
    scroller.append(first, second);
    document.body.append(scroller);
    const glide = createRowGlide(scroller, { allowed: () => true, isNew: () => true });
    using _scroller = {
      [Symbol.dispose]: () => {
        glide.dispose();
        scroller.remove();
      },
    };
    glide.capture();

    const added = row("x", 30);
    scroller.append(added);
    second.style.top = "90px";
    glide.update();

    const ids = (element: Element) => element.getAnimations().map((animation) => animation.id);
    expect(ids(added)).toEqual(["nv-enter"]);
    expect(ids(second)).toEqual(["nv-glide"]);
    expect(ids(first)).toEqual([]);
    // Before the first frame the pushed row is still where it was.
    expect(
      Math.round(second.getBoundingClientRect().top - scroller.getBoundingClientRect().top),
    ).toBe(30);
  });

  it("knows an old row from a new one in a window that opened later", async () => {
    using _clock = vi.spyOn(performance, "now").mockReturnValue(100_000);
    const frame = document.createElement("iframe");
    document.body.append(frame);
    using _frame = { [Symbol.dispose]: () => frame.remove() };
    const scroller = document.createElement("div");
    scroller.style.cssText = "position:relative;height:100px;overflow:auto";
    scroller.append(row("first", 0));
    frame.contentDocument!.body.append(scroller);

    const arrivals = new Map([
      ["old", 97_500],
      ["new", 100_000],
    ]);
    const motion = createTimelineMotion(
      scroller,
      {
        scrollNode: scroller,
        subscribe: () => () => {},
        navigate: () => {},
        holdProgrammaticScroll: () => () => {},
        followReleased: () => {},
        onFollowReleased: () => () => {},
      },
      () => ({ following: false, suspended: false, arrivedAt: (id) => arrivals.get(id) }),
    );
    using _motion = { [Symbol.dispose]: () => motion.dispose() };
    motion.setBusy(true);
    const [old, fresh] = [row("old", 30), row("new", 60)];
    scroller.append(old, fresh);

    await vi.waitFor(() => expect(fresh.getAnimations().map(({ id }) => id)).toEqual(["nv-enter"]));
    expect(old.getAnimations()).toEqual([]);
  });

  it("shows the agent at work and the queue on the round button of its own column", async () => {
    await using screen = await render(
      <div data-chat-column>
        <ScrollToEndButton summary="2 queued" bottom={0} onScrollToEnd={() => {}} />
      </div>,
    );
    const button = screen.getByRole("button", { name: "Scroll to end · 2 queued" });
    await expect.element(button).toBeVisible();
    expect(button.element().querySelector("[data-scroll-to-end-running]")).toBeNull();

    using _status = {
      release: publishTimelineStatus(screen.container.querySelector("[data-chat-column]")!, {
        running: true,
        queued: 2,
      }),
      [Symbol.dispose]() {
        this.release();
      },
    };

    await vi.waitFor(() => {
      expect(button.element().querySelector("[data-scroll-to-end-running]")).not.toBeNull();
      expect(button.element().querySelector("[data-scroll-to-end-queued]")?.textContent).toBe("2");
    });
    const { width, height } = button.element().getBoundingClientRect();
    expect(width).toBe(height);
  });
});

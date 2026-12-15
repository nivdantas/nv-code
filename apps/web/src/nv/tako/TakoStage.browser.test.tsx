import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { ChatCanvasContext } from "~/components/chat/ChatCanvasContext";
import { resolveChatCanvasLayout } from "~/components/chat/chatCanvasLayout";
import { TAKO_INK_THEME_ID } from "../theme/takoInk";
import { refreshTheme } from "~/hooks/useTheme";
import { TakoStage } from "./TakoStage";

function mountStage(input: {
  readonly width: number;
  readonly detailsCard?: {
    readonly left: number;
    readonly right: number;
    readonly bottom: number;
  } | null;
}) {
  const container = { width: input.width, height: 800 };
  const layout = resolveChatCanvasLayout({
    container,
    preview: null,
    maxChatWidth: 736,
    detailsCard: input.detailsCard ?? null,
  });
  return {
    layout,
    element: (
      <ChatCanvasContext
        value={{
          container,
          lane: { padding: 48, minChatWidth: 640 },
          layout,
          previewKey: null,
          measureDetailsCard: () => {},
          detailsCardTopInset: 0,
          preferredDetailsCard: null,
          detailsCardPlacement: null,
        }}
      >
        <div
          data-workspace-area="conversation"
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-x-clip bg-background"
          style={{ width: `${input.width}px`, height: "800px" }}
        >
          <TakoStage
            threadKey="env:t1"
            isWorking={false}
            latestRunId="run-1"
            latestRunStatus="completed"
          />
        </div>
      </ChatCanvasContext>
    ),
  };
}

it("keeps TakoStage strictly inside the left gutter without widening the conversation container", async () => {
  localStorage.setItem("t3code:theme", TAKO_INK_THEME_ID);
  // useTheme caches its snapshot at import.
  refreshTheme();
  try {
    const wide = mountStage({ width: 1360 });
    await using wideScreen = await render(wide.element);
    const conv = wideScreen.container.querySelector<HTMLElement>(
      '[data-workspace-area="conversation"]',
    )!;
    const stage = wideScreen.container.querySelector<HTMLElement>("[data-nv-tako-stage]")!;
    expect(stage.hidden).toBe(false);
    expect(conv.scrollWidth).toBe(conv.clientWidth);

    const convRect = conv.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    expect(stageRect.right - convRect.left).toBeLessThanOrEqual(wide.layout.chat.left - 16);

    const actors = stage.querySelectorAll<HTMLElement>("[data-nv-companion]");
    expect(actors).toHaveLength(2);
    for (const actor of actors) {
      const rect = actor.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(stageRect.left);
      expect(rect.right).toBeLessThanOrEqual(stageRect.right);
    }

    // When an inline thread details card shifts the chat left, the gutter shrinks and hides the pets
    // instead of letting them overlap the chat or widen the container.
    const shifted = mountStage({
      width: 1160,
      detailsCard: { left: 868, right: 1148, bottom: 500 },
    });
    await using shiftedScreen = await render(shifted.element);
    const shiftedConv = shiftedScreen.container.querySelector<HTMLElement>(
      '[data-workspace-area="conversation"]',
    )!;
    const shiftedStage =
      shiftedScreen.container.querySelector<HTMLElement>("[data-nv-tako-stage]")!;
    expect(shiftedStage.hidden).toBe(true);
    expect(shiftedStage.querySelectorAll("[data-nv-companion]")).toHaveLength(0);
    expect(shiftedConv.scrollWidth).toBe(shiftedConv.clientWidth);
  } finally {
    localStorage.removeItem("t3code:theme");
    refreshTheme();
  }
});

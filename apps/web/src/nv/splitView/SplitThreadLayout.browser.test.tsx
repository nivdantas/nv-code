import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { use } from "react";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";

import "~/index.css";
import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { SplitThreadLayout } from "./SplitThreadLayout";
import { useSplitViewStore } from "./splitViewStore";

const envId = EnvironmentId.make("env-split-test");
const threadA = scopeThreadRef(envId, ThreadId.make("thread-a"));
const threadB = scopeThreadRef(envId, ThreadId.make("thread-b"));

function useSplitStoreReset(): Disposable {
  useSplitViewStore.getState().resetForTest();
  return {
    [Symbol.dispose]: () => {
      useSplitViewStore.getState().resetForTest();
    },
  };
}

function MockPane({ label, testId }: { readonly label: string; readonly testId: string }) {
  const isBackground = use(BackgroundThreadContext);
  return (
    <div data-testid={testId} data-background={isBackground ? "true" : "false"}>
      <span>{label}</span>
      <textarea aria-label={`${label} composer`} />
    </div>
  );
}

describe("SplitThreadLayout", () => {
  it("renders two panes, updates focus and BackgroundThreadContext, resizes with keyboard, and closes", async () => {
    using _reset = useSplitStoreReset();
    await page.viewport(1280, 800);
    useSplitViewStore.getState().openSecondary(threadB, threadA);

    await using screen = await render(
      <SharedTooltipProvider>
        <div style={{ width: "1200px", height: "700px", display: "flex" }}>
          <SplitThreadLayout
            primaryTarget={{ kind: "server", threadRef: threadA }}
            background={false}
            renderSecondaryPane={(ref) => (
              <MockPane label={`Secondary ${ref.threadId}`} testId="secondary-pane" />
            )}
          >
            <MockPane label="Primary thread-a" testId="primary-pane" />
          </SplitThreadLayout>
        </div>
      </SharedTooltipProvider>,
    );

    const primary = screen.getByTestId("primary-pane");
    const secondary = screen.getByTestId("secondary-pane");
    await expect.element(secondary).toBeVisible();
    expect(
      screen.container
        .querySelector("[data-nv-split-container]")
        ?.getAttribute("data-nv-split-container"),
    ).toBe("split");

    // Newly opened secondary pane starts focused; primary stands down global shortcuts.
    await expect.element(primary).toHaveAttribute("data-background", "true");
    await expect.element(secondary).toHaveAttribute("data-background", "false");

    // Clicking inside primary pane moves focus and BackgroundThreadContext to primary.
    await primary.click();
    await expect.element(primary).toHaveAttribute("data-background", "false");
    await expect.element(secondary).toHaveAttribute("data-background", "true");

    // Keyboard arrow resize on the separator adjusts the persisted split ratio and Enter resets it.
    const divider = screen.getByRole("separator", { name: "Resize split view" });
    await expect.element(divider).toHaveAttribute("aria-valuenow", "50");
    (divider.element() as HTMLElement).focus();
    divider
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
    await expect.element(divider).toHaveAttribute("aria-valuenow", "55");
    divider
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    await expect.element(divider).toHaveAttribute("aria-valuenow", "50");

    // Closing the secondary pane returns cleanly to single-pane mode.
    await screen.getByRole("button", { name: "Close split pane" }).click();
    expect(useSplitViewStore.getState().secondaryThread).toBeNull();
    await expect.element(primary).toHaveAttribute("data-background", "false");
    expect(
      screen.container
        .querySelector("[data-nv-split-container]")
        ?.getAttribute("data-nv-split-container"),
    ).toBe("single");
  });

  it("swaps primary and secondary panes from the secondary header control", async () => {
    using _reset = useSplitStoreReset();
    await page.viewport(1280, 800);
    useSplitViewStore.getState().openSecondary(threadB, threadA);

    await using screen = await render(
      <SharedTooltipProvider>
        <div style={{ width: "1200px", height: "700px", display: "flex" }}>
          <SplitThreadLayout
            primaryTarget={{ kind: "server", threadRef: threadA }}
            background={false}
            renderSecondaryPane={(ref) => (
              <MockPane label={`Secondary ${ref.threadId}`} testId="secondary-pane" />
            )}
          >
            <MockPane label="Primary thread-a" testId="primary-pane" />
          </SplitThreadLayout>
        </div>
      </SharedTooltipProvider>,
    );

    await expect.element(screen.getByText("Secondary thread-b")).toBeVisible();
    await screen.getByRole("button", { name: "Swap split panes" }).click();
    expect(useSplitViewStore.getState().secondaryThread).toEqual(threadA);
    expect(useSplitViewStore.getState().focusedPane).toBe("primary");
  });

  it("falls back to single pane on narrow widths without clearing the remembered split thread", async () => {
    using _reset = useSplitStoreReset();
    await page.viewport(640, 800);
    useSplitViewStore.getState().openSecondary(threadB, threadA);

    await using screen = await render(
      <SharedTooltipProvider>
        <div style={{ width: "640px", height: "700px", display: "flex" }}>
          <SplitThreadLayout
            primaryTarget={{ kind: "server", threadRef: threadA }}
            background={false}
            renderSecondaryPane={(ref) => (
              <MockPane label={`Secondary ${ref.threadId}`} testId="secondary-pane" />
            )}
          >
            <MockPane label="Primary thread-a" testId="primary-pane" />
          </SplitThreadLayout>
        </div>
      </SharedTooltipProvider>,
    );

    const primary = screen.getByTestId("primary-pane");
    await expect.element(primary).toHaveAttribute("data-background", "false");
    expect(
      screen.container
        .querySelector("[data-nv-split-container]")
        ?.getAttribute("data-nv-split-container"),
    ).toBe("single");
    expect(useSplitViewStore.getState().secondaryThread).toEqual(threadB);
  });
});

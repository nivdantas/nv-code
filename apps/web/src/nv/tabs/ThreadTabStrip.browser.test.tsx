import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouterState,
} from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { render } from "../../../test/render";
import { useSplitViewStore } from "../splitView/splitViewStore";
import { ThreadTabStrip } from "./ThreadTabStrip";
import { threadTabKey, useThreadTabsStore } from "./threadTabsStore";

const envId = EnvironmentId.make("env-tabs-test");
const threadA = scopeThreadRef(envId, ThreadId.make("thread-a"));
const threadB = scopeThreadRef(envId, ThreadId.make("thread-b"));

function tabOf(threadRef: typeof threadA, title: string) {
  return { kind: "server" as const, threadRef, title, settled: false };
}

function StripFromRoute() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const threadId = pathname.split("/")[2] ?? "";
  return (
    <SharedTooltipProvider>
      <ThreadTabStrip
        target={{ kind: "server", threadRef: scopeThreadRef(envId, ThreadId.make(threadId)) }}
        background={false}
      />
      <div data-nv-tab-content="" />
      <Outlet />
    </SharedTooltipProvider>
  );
}

function createThreadRouter(initialPath: string) {
  const rootRoute = createRootRoute({ component: StripFromRoute });
  const threadRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "$environmentId/$threadId",
  });
  return createRouter({
    routeTree: rootRoute.addChildren([threadRoute]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
}

it("closing the shown tab opens its neighbor and leaves the thread itself alone", async () => {
  using _tabs = {
    [Symbol.dispose]: () => {
      useThreadTabsStore.setState({ tabs: [] });
      window.localStorage.removeItem("nv-code:thread-tabs:v1");
    },
  };
  using _split = {
    [Symbol.dispose]: () => {
      useSplitViewStore.getState().resetForTest();
    },
  };
  useSplitViewStore.getState().resetForTest();
  useThreadTabsStore.setState({
    tabs: [tabOf(threadA, "Alpha"), tabOf(threadB, "Beta")],
  });
  await page.viewport(1280, 800);

  const router = createThreadRouter(`/${envId}/${threadB.threadId}`);
  await router.load();
  // The strip navigates thread routes, which the default test router does not have.
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const tabs = screen.getByRole("navigation", { name: "Open threads" });
  await expect.element(tabs.getByText("Alpha")).toBeVisible();
  await expect.element(tabs.getByText("Beta")).toBeVisible();

  await userEvent.click(tabs.getByRole("button", { name: "Close Beta" }));
  await expect.element(tabs.getByText("Beta")).not.toBeInTheDocument();
  await expect.element(tabs.getByText("Alpha")).toBeVisible();
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${envId}/${threadA.threadId}`),
  );
  expect(useThreadTabsStore.getState().tabs.map(threadTabKey)).toEqual([
    threadTabKey(tabOf(threadA, "Alpha")),
  ]);

  await router.navigate({ href: `/${envId}/${threadB.threadId}` });
  expect(router.state.location.pathname).toBe(`/${envId}/${threadB.threadId}`);
  await expect.element(tabs.getByRole("button", { name: "Close Thread" })).toBeVisible();
});

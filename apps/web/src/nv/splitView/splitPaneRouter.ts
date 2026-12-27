import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type NavigateOptions } from "@tanstack/react-router";

import type { AppRouter } from "~/router";
import { isSameSplitThreadRef, useSplitViewStore } from "./splitViewStore";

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

export function createSplitPaneRouter(router: AppRouter): AppRouter {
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

import { describe, expect, it } from "vite-plus/test";

import { mayBorrowProjectIcon } from "./borrowedProjectIcon";

function project(workspaceRoot: string, rootPath: string | undefined = "/code/mono") {
  return {
    workspaceRoot,
    archivedAt: null,
    repositoryIdentity: {
      canonicalKey: "github.com/acme/mono",
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: "https://github.com/acme/mono.git",
      },
      ...(rootPath ? { rootPath } : {}),
    },
  };
}

describe("mayBorrowProjectIcon", () => {
  const api = project("/code/mono/apps/api");

  it("keeps the folders of a monorepo apart, also when one is opened through a link", () => {
    expect(mayBorrowProjectIcon(api, project("/code/mono/apps/web"))).toBe(false);
    expect(mayBorrowProjectIcon(project("/code/linked"), project("/code/mono/apps/web"))).toBe(
      false,
    );
  });

  it("borrows from the same folder on another machine and from the repository's root", () => {
    expect(mayBorrowProjectIcon(api, project("/srv/mono/apps/api", "/srv/mono"))).toBe(true);
    expect(mayBorrowProjectIcon(api, project("/code/mono"))).toBe(true);
    expect(mayBorrowProjectIcon(project("/code/mono"), api)).toBe(true);
  });

  it("still borrows when a server does not say where the repository starts", () => {
    expect(mayBorrowProjectIcon(api, project("/code/mono/apps/web", ""))).toBe(true);
  });
});

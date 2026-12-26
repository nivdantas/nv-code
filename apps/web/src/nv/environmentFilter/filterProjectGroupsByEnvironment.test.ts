import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { filterProjectGroupsByEnvironment } from "./filterProjectGroupsByEnvironment";

const primaryEnvironmentId = EnvironmentId.make("env-primary");
const remoteEnvironmentId = EnvironmentId.make("env-remote");

function makeSnapshot(
  overrides: Partial<SidebarProjectSnapshot> & Pick<SidebarProjectSnapshot, "projectKey">,
): SidebarProjectSnapshot {
  const environmentId = overrides.environmentId ?? primaryEnvironmentId;
  const id = overrides.id ?? ProjectId.make("project-1");
  const member = {
    environmentId,
    id,
    title: overrides.displayName ?? "repo",
    workspaceRoot: "/tmp/repo",
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
    physicalProjectKey: `${environmentId}:${id}`,
    environmentLabel: environmentId === remoteEnvironmentId ? "remote" : "primary",
    ...overrides,
  };
  return {
    ...member,
    ...overrides,
    projectKey: overrides.projectKey,
    displayName: overrides.displayName ?? "repo",
    groupedProjectCount: overrides.groupedProjectCount ?? 1,
    environmentPresence: overrides.environmentPresence ?? "local-only",
    allRemoteMembersAreDesktopLocal: false,
    allRemoteMembersAreWsl: false,
    remoteEnvironmentLabels: [],
    pinned: false,
    archived: false,
    memberProjects: overrides.memberProjects ?? [member],
    memberProjectRefs: overrides.memberProjectRefs ?? [
      { environmentId: member.environmentId, projectId: member.id },
    ],
  } as SidebarProjectSnapshot;
}

describe("filterProjectGroupsByEnvironment", () => {
  it("returns the same array when the filter is All", () => {
    const groups = [makeSnapshot({ projectKey: "a" })];
    expect(filterProjectGroupsByEnvironment(groups, null)).toBe(groups);
  });

  it("keeps projectKey stable and targets the member on the chosen machine", () => {
    const remoteId = ProjectId.make("project-remote");
    const groups = [
      makeSnapshot({
        projectKey: "shared",
        displayName: "shared",
        environmentId: primaryEnvironmentId,
        id: ProjectId.make("project-primary"),
        environmentPresence: "mixed",
        groupedProjectCount: 2,
        memberProjects: [
          {
            environmentId: primaryEnvironmentId,
            id: ProjectId.make("project-primary"),
            title: "shared",
            workspaceRoot: "/tmp/shared",
            repositoryIdentity: null,
            defaultModelSelection: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            scripts: [],
            physicalProjectKey: "p1",
            environmentLabel: "primary",
          },
          {
            environmentId: remoteEnvironmentId,
            id: remoteId,
            title: "shared",
            workspaceRoot: "/remote/shared",
            repositoryIdentity: null,
            defaultModelSelection: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            scripts: [],
            physicalProjectKey: "p2",
            environmentLabel: "remote",
          },
        ],
        memberProjectRefs: [
          { environmentId: primaryEnvironmentId, projectId: ProjectId.make("project-primary") },
          { environmentId: remoteEnvironmentId, projectId: remoteId },
        ],
      }),
    ];

    const [remoteGroup] = filterProjectGroupsByEnvironment(groups, remoteEnvironmentId);
    expect(remoteGroup?.projectKey).toBe("shared");
    expect(remoteGroup?.environmentId).toBe(remoteEnvironmentId);
    expect(remoteGroup?.id).toBe(remoteId);
    expect(remoteGroup?.workspaceRoot).toBe("/remote/shared");
    expect(remoteGroup?.memberProjects).toHaveLength(1);
    expect(remoteGroup?.memberProjectRefs).toEqual([
      { environmentId: remoteEnvironmentId, projectId: remoteId },
    ]);
  });
});

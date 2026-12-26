import {
  isPickableProjectMember,
  selectGroupDefaultProject,
} from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";

export function filterProjectGroupsByEnvironment(
  groups: readonly SidebarProjectSnapshot[],
  environmentId: EnvironmentId | null,
): readonly SidebarProjectSnapshot[] {
  if (environmentId === null) return groups;

  return groups.flatMap((group) => {
    const memberProjects = group.memberProjects.filter(
      (member) => member.environmentId === environmentId && isPickableProjectMember(member),
    );
    if (memberProjects.length === 0) return [];

    const memberProjectRefs = group.memberProjectRefs.filter(
      (projectRef) => projectRef.environmentId === environmentId,
    );
    const representative =
      selectGroupDefaultProject(memberProjects) ??
      memberProjects.find(
        (member) => member.environmentId === group.environmentId && member.id === group.id,
      ) ??
      memberProjects[0]!;

    const environmentPresence =
      group.environmentPresence === "mixed"
        ? environmentId === group.environmentId
          ? ("local-only" as const)
          : ("remote-only" as const)
        : group.environmentPresence;

    return [
      {
        ...representative,
        projectKey: group.projectKey,
        displayName: group.displayName,
        groupedProjectCount: memberProjects.length,
        environmentPresence,
        allRemoteMembersAreDesktopLocal:
          environmentPresence === "remote-only" && group.allRemoteMembersAreDesktopLocal,
        allRemoteMembersAreWsl:
          environmentPresence === "remote-only" && group.allRemoteMembersAreWsl,
        memberProjects,
        memberProjectRefs,
        remoteEnvironmentLabels: [],
        pinned: group.pinned,
        archived: group.archived,
      },
    ];
  });
}

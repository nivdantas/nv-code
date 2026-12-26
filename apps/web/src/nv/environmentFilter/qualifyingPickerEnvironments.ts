import { isPickableProjectMember } from "@t3tools/client-runtime/state/project-grouping";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";

export function qualifyingEnvironmentIdsForProjectPicker(
  groups: readonly SidebarProjectSnapshot[],
  scratchWorkspaceRootFor: (environmentId: EnvironmentId) => string | null,
): readonly EnvironmentId[] {
  const environmentIds = new Set<EnvironmentId>();
  for (const group of groups) {
    for (const member of group.memberProjects) {
      if (
        isPickableProjectMember(member) &&
        !isScratchProject(member, scratchWorkspaceRootFor(member.environmentId))
      ) {
        environmentIds.add(member.environmentId);
      }
    }
  }
  return [...environmentIds];
}

import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  findSameRepositoryFolderProject,
  isRepositoryRootProject,
} from "@t3tools/client-runtime/state/project-grouping";

type IconProject = Pick<EnvironmentProject, "workspaceRoot" | "repositoryIdentity" | "archivedAt">;

/**
 * Whether a project without an icon may show `lender`'s. Each folder of a monorepo is a project of
 * its own, so only the same folder on another machine or the repository's root stands in for it.
 */
export function mayBorrowProjectIcon(project: IconProject, lender: IconProject): boolean {
  // An older server does not say where the repository starts.
  if (!project.repositoryIdentity?.rootPath || !lender.repositoryIdentity?.rootPath) return true;
  return (
    isRepositoryRootProject(project) ||
    isRepositoryRootProject(lender) ||
    findSameRepositoryFolderProject(project, [lender]) !== undefined
  );
}

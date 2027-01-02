import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
  DraftHeroProjectPicker,
  useProjectPicker,
  type ProjectPickerTarget,
} from "../../components/chat/DraftHeroHeadline";

/**
 * Project breadcrumb trigger in ChatHeader that opens the shared project picker:
 * on an existing thread, leads with "New thread in <this project>", then other projects,
 * "No project", and "Add project"; on an unsent draft, moves the draft to the picked project.
 */
export function HeaderProjectPicker({
  children,
  ...target
}: ProjectPickerTarget & { readonly children: ReactNode }) {
  const gt = useGT();
  const { pickerProps } = useProjectPicker(target);
  const currentLabel = pickerProps.isScratchDraft
    ? gt`No project`
    : (pickerProps.resolvedProjectTitle ?? gt`Choose a project`);

  return (
    <DraftHeroProjectPicker
      {...pickerProps}
      variant="header"
      startsThread={target.draftId === null}
      align="start"
      tooltip={target.draftId === null ? gt`New thread in…` : gt`Choose a project`}
      triggerAriaLabel={
        target.draftId === null
          ? gt`New thread in ${{ project: currentLabel }}`
          : gt`Choose a project (${{ project: currentLabel }})`
      }
      trigger={
        <button
          type="button"
          className="group/project-picker inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:text-foreground"
          data-abandons-rename
        />
      }
    >
      {children}
      <ChevronDownIcon
        aria-hidden
        className="-ml-0.5 size-3.5 shrink-0 opacity-50 transition-opacity group-hover/project-picker:opacity-100 group-focus-visible/project-picker:opacity-100 group-data-popup-open/project-picker:opacity-100"
      />
    </DraftHeroProjectPicker>
  );
}

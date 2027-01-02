import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { DraftId } from "~/composerDraftStore";
import { useComposerDraftStore } from "~/composerDraftStore";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind, ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { T, useGT, Var } from "gt-react";
import { FolderPlusIcon, ListTreeIcon, SquarePenIcon } from "lucide-react";
import { useAtomValue } from "@effect/atom-react";
import { useRef, useState, type ReactElement, type ReactNode } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { shortcutLabelForCommand } from "~/keybindings";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useOrderWhileOpen } from "~/hooks/useOrderWhileOpen";
import { moveDraftToProject } from "~/lib/moveDraftToProject";
import { readNewThreadProject } from "~/lib/newThreadProject";
import { useProjectPin } from "~/hooks/useProjectGroupUpdate";
import { useScratchProject } from "~/hooks/useScratchProject";
import { textDirection } from "~/textDirection";
import { useClientSettings } from "~/hooks/useSettings";
import { isTriagePrompt } from "@t3tools/shared/triagePrompt";
import {
  groupIconFallbacks,
  isPickableProjectMember,
  pickableProjectGroups,
  resolveProjectDisplayTitle,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import {
  buildSidebarProjectPickerEntries,
  projectGroupsSpanEnvironments,
  type SidebarProjectPickerEntry,
  type SidebarProjectSnapshot,
} from "~/sidebarProjectGrouping";
import { useProjects } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { ProjectEnvironmentBadge, ProjectOfflineLabel } from "../ProjectEnvironmentBadge";
import { ProjectFavicon } from "../ProjectFavicon";
import { isProjectPinShortcut, ProjectPinButton } from "../ProjectPinButton";
import { useSortedProjectGroups } from "../CommandPaletteLookups";
import { useVirtualizedCombobox, VirtualizedComboboxList } from "../VirtualizedComboboxList";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../ui/combobox";
import { Tooltip, TooltipPopup, TooltipScrollDismissArea, TooltipTrigger } from "../ui/tooltip";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { InlineButton } from "../ui/button";
import { DraftProjectName } from "./DraftProjectName";
import { DraftHeroProjectHeading } from "./DraftHeroProjectHeading";
import { TriageDraftHero } from "./TriageDraftHero";
import { EnvironmentFilterChips } from "~/nv/environmentFilter/EnvironmentFilterChips";
import { filterProjectGroupsByEnvironment } from "~/nv/environmentFilter/filterProjectGroupsByEnvironment";
import { qualifyingEnvironmentIdsForProjectPicker } from "~/nv/environmentFilter/qualifyingPickerEnvironments";
import { useEffectiveEnvironmentFilter } from "~/nv/environmentFilter/useEffectiveEnvironmentFilter";

const NEW_THREAD_CURRENT_VALUE = "new-thread-current-project";
const NO_PROJECT_VALUE = "no-project";
const ADD_PROJECT_VALUE = "add-project";

const EMPTY_STRING_LIST: readonly string[] = [];
const EMPTY_PICKER_ENTRY_MAP: ReadonlyMap<string, SidebarProjectPickerEntry> = new Map();

export interface ProjectPickerTarget {
  readonly draftId: DraftId | null;
  readonly activeProjectRef: ScopedProjectRef | null;
  readonly activeProjectTitle: string | null;
}

export function useProjectPicker({
  draftId,
  activeProjectRef,
  activeProjectTitle,
}: ProjectPickerTarget) {
  const projects = useProjects();
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const openAddProject = () => openCommandPalette({ open: "add-project", draftId });
  const { scratchEnvironmentId, scratchWorkspaceRootFor, openScratchProject } = useScratchProject();
  const openProjectDraft = useNewThreadHandler();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);

  const environmentLabelById = new Map(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  const projectGroups = useSortedProjectGroups(environmentLabelById);
  const pickableGroups = pickableProjectGroups(projectGroups);
  const showProjectEnvironments = projectGroupsSpanEnvironments(projectGroups);
  const environmentMachineById = new Map(
    environments.map(
      (environment) =>
        [
          environment.environmentId,
          resolveEnvironmentMachineKind(environment.serverConfig),
        ] as const,
    ),
  );
  const activeProjectGroup =
    activeProjectRef === null
      ? null
      : (projectGroups.find((group) =>
          group.memberProjectRefs.some(
            (projectRef) => scopedProjectKey(projectRef) === scopedProjectKey(activeProjectRef),
          ),
        ) ?? null);
  const activeProjectKey = activeProjectGroup?.projectKey ?? "";
  const canChooseProject = pickableGroups.some((group) =>
    group.memberProjects.some(isPickableProjectMember),
  );
  const activeProject =
    activeProjectRef === null
      ? null
      : (projects.find(
          (project) =>
            project.environmentId === activeProjectRef.environmentId &&
            project.id === activeProjectRef.projectId,
        ) ?? null);
  const resolvedProjectTitle = activeProject
    ? resolveProjectDisplayTitle(activeProject, projects, projectGroupingSettings)
    : activeProjectTitle;
  const scratchTargetEnvironmentId = scratchEnvironmentId(activeProjectRef?.environmentId ?? null);
  const scratchWorkspaceRoot = scratchWorkspaceRootFor(scratchTargetEnvironmentId);
  const isScratchDraft =
    activeProject !== null &&
    isScratchProject(activeProject, scratchWorkspaceRootFor(activeProject.environmentId));

  // The picker can change the draft's target while the no-project home is
  // still being opened; a stale continuation must not retarget it again. Picking
  // a project clears the pending request, and the draft session is compared
  // against the store when the scratch project arrives.
  const pendingScratchRef = useRef<symbol | null>(null);
  const draftTargetKey = () => {
    const session = draftId ? useComposerDraftStore.getState().getDraftSession(draftId) : null;
    return session
      ? `${session.environmentId}:${session.projectId}:${session.logicalProjectKey}`
      : null;
  };
  const selectProject = (project: (typeof projects)[number]) => {
    pendingScratchRef.current = null;
    if (!draftId) {
      return openProjectDraft(scopeProjectRef(project.environmentId, project.id));
    }
    if (!moveDraftToProject(draftId, project)) {
      const projectRef = scopeProjectRef(project.environmentId, project.id);
      const group = useComposerDraftStore.getState().getDraftSession(draftId)?.group;
      return group ? openProjectDraft(projectRef, { group }) : openProjectDraft(projectRef);
    }
  };
  const startScratch = async (preferredEnvironmentId?: EnvironmentId | null): Promise<boolean> => {
    const targetEnvironmentId =
      scratchEnvironmentId(preferredEnvironmentId ?? activeProjectRef?.environmentId ?? null) ??
      scratchTargetEnvironmentId;
    if (targetEnvironmentId === null || (draftId !== null && isScratchDraft)) {
      return false;
    }
    const request = Symbol("scratch");
    pendingScratchRef.current = request;
    const requestedTarget = draftTargetKey();
    const project = await openScratchProject(targetEnvironmentId);
    if (!project || pendingScratchRef.current !== request || draftTargetKey() !== requestedTarget) {
      return false;
    }
    pendingScratchRef.current = null;
    await selectProject(project);
    return true;
  };
  const startNewThreadInCurrentProject = () => {
    if (isScratchDraft) {
      void startScratch();
      return;
    }
    if (activeProject) {
      void selectProject(readNewThreadProject(activeProject));
    }
  };

  return {
    environments,
    activeProject,
    canChooseProject,
    scratchWorkspaceRoot,
    keybindings,
    startScratch,
    pickerProps: {
      pickableGroups,
      activeProjectRef,
      activeProjectKey,
      resolvedProjectTitle,
      isScratchDraft,
      showProjectEnvironments,
      primaryEnvironmentId,
      environmentLabelById,
      environmentMachineById,
      keybindings,
      scratchWorkspaceRootFor,
      canStartScratch: scratchTargetEnvironmentId !== null && (draftId === null || !isScratchDraft),
      onSelectProject: selectProject,
      onStartScratch: startScratch,
      onNewThreadInCurrentProject: startNewThreadInCurrentProject,
      onOpenAddProject: openAddProject,
    },
  };
}

export function DraftHeroHeadline(target: ProjectPickerTarget) {
  const { draftId, activeProjectRef, activeProjectTitle } = target;
  const gt = useGT();
  const {
    environments,
    activeProject,
    canChooseProject,
    scratchWorkspaceRoot,
    keybindings,
    startScratch,
    pickerProps,
  } = useProjectPicker(target);
  const { resolvedProjectTitle, isScratchDraft, onOpenAddProject: openAddProject } = pickerProps;
  const hasResolvedProject = activeProjectTitle !== null;
  const shouldShowProjectMenu = canChooseProject;
  // A boolean, so typing in a draft does not re-render the hero.
  const isTriageDraftPrompt = useComposerDraftStore((store) =>
    draftId ? isTriagePrompt(store.getComposerDraft(draftId)?.prompt ?? "") : false,
  );
  const groupName = useComposerDraftStore((store) =>
    draftId ? (store.getDraftSession(draftId)?.group?.name ?? null) : null,
  );
  // A machine with Thread groups off starts the thread ungrouped, so the draft names no group.
  const sendsToGroup =
    environments.find((entry) => entry.environmentId === activeProjectRef?.environmentId)
      ?.serverConfig?.settings.threadGroupsEnabled === true;

  const projectSelector = shouldShowProjectMenu ? (
    <DraftHeroProjectPicker {...pickerProps} />
  ) : (
    <button
      type="button"
      onClick={openAddProject}
      className="pointer-events-auto inline min-w-0 max-w-full cursor-pointer border-muted-foreground/35 border-b border-dotted text-muted-foreground/60 transition-colors hover:border-muted-foreground/60 hover:text-muted-foreground/80 focus-visible:rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <DraftProjectName value={resolvedProjectTitle ?? gt`Add a project`} singleLine />
    </button>
  );

  const noProjectShortcut = shortcutLabelForCommand(keybindings, "chat.newWithoutProject");
  const orStartWithoutProject =
    scratchWorkspaceRoot !== null && !isScratchDraft && (hasResolvedProject || canChooseProject) ? (
      <Tooltip>
        <TooltipTrigger
          render={
            <InlineButton
              tone="muted"
              className="pointer-events-auto"
              onClick={() =>
                void startScratch().then((started) => {
                  if (started) {
                    document.querySelector<HTMLElement>("[data-draft-project-trigger]")?.focus();
                  }
                })
              }
            />
          }
        >
          <T>or start without a project</T>
        </TooltipTrigger>
        {noProjectShortcut ? <TooltipPopup side="bottom">{noProjectShortcut}</TooltipPopup> : null}
      </Tooltip>
    ) : null;

  if (isScratchDraft && activeProject !== null && isTriageDraftPrompt) {
    const environment = environments.find(
      (entry) => entry.environmentId === activeProject.environmentId,
    );
    return (
      <TriageDraftHero
        machineLabel={environment?.label ?? null}
        serverVersion={environment?.serverConfig?.environment.serverVersion ?? null}
        connected={environment?.connection.phase === "connected"}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      {hasResolvedProject && !isScratchDraft ? (
        <DraftHeroProjectHeading projectName={resolvedProjectTitle ?? gt`Choose a project`}>
          {projectSelector}
        </DraftHeroProjectHeading>
      ) : (
        <h1 className="w-full text-center font-normal text-2xl text-foreground tracking-tight sm:text-3xl">
          {isScratchDraft ? (
            <T>What should we work on?</T>
          ) : canChooseProject ? (
            <T>
              <Var>{projectSelector}</Var> to start
            </T>
          ) : (
            <T>Add a project to start</T>
          )}
        </h1>
      )}
      {scratchWorkspaceRoot === null ? null : (
        <p className="mt-2 flex h-6 w-full items-center justify-center text-sm">
          {isScratchDraft ? projectSelector : orStartWithoutProject}
        </p>
      )}
      {groupName === null || !sendsToGroup ? null : (
        <p className="mt-2 flex max-w-full items-center justify-center gap-1.5 text-muted-foreground text-sm">
          <ListTreeIcon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{gt`In group ${{ name: groupName }}`}</span>
        </p>
      )}
    </div>
  );
}

export function DraftHeroProjectPicker({
  pickableGroups,
  activeProjectRef,
  activeProjectKey,
  resolvedProjectTitle,
  isScratchDraft,
  showProjectEnvironments,
  primaryEnvironmentId,
  environmentLabelById,
  environmentMachineById,
  keybindings,
  scratchWorkspaceRootFor,
  variant = "draft-hero",
  startsThread = false,
  canStartScratch = false,
  onSelectProject,
  onStartScratch,
  onNewThreadInCurrentProject,
  onOpenAddProject,
  align = "center",
  tooltip,
  trigger,
  triggerAriaLabel,
  children,
}: {
  readonly pickableGroups: readonly SidebarProjectSnapshot[];
  readonly activeProjectRef: ScopedProjectRef | null;
  readonly activeProjectKey: string;
  readonly resolvedProjectTitle: string | null;
  readonly isScratchDraft: boolean;
  readonly showProjectEnvironments: boolean;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environmentLabelById: ReadonlyMap<EnvironmentId, string>;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly scratchWorkspaceRootFor: (environmentId: EnvironmentId) => string | null;
  readonly variant?: "draft-hero" | "header";
  readonly startsThread?: boolean;
  readonly canStartScratch?: boolean;
  readonly onSelectProject: (project: EnvironmentProject) => void;
  readonly onStartScratch?: (environmentId: EnvironmentId | null) => Promise<boolean>;
  readonly onNewThreadInCurrentProject?: () => void;
  readonly onOpenAddProject: () => void;
  readonly align?: "start" | "center";
  readonly tooltip?: string | null;
  readonly trigger?: ReactElement;
  readonly triggerAriaLabel?: string;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const isHeader = variant === "header";
  const triggerLabel = isScratchDraft
    ? gt`No project`
    : (resolvedProjectTitle ?? gt`Choose a project`);
  const resolvedTooltip =
    tooltip !== undefined
      ? tooltip
      : resolvedProjectTitle && !isScratchDraft
        ? resolvedProjectTitle
        : null;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [popupMounted, setPopupMounted] = useState(false);
  const hasPopupContent = pickerOpen || popupMounted;
  const [pickerQuery, setPickerQuery] = useState("");
  const baseFilter = ComboboxPrimitive.useFilter();
  const combobox = useVirtualizedCombobox();
  const { canPinProjectGroup, toggleProjectGroupPin } = useProjectPin();
  const qualifyingEnvironmentIds = qualifyingEnvironmentIdsForProjectPicker(
    pickableGroups,
    scratchWorkspaceRootFor,
  );
  const filterEnvironmentId = useEffectiveEnvironmentFilter(qualifyingEnvironmentIds);
  const filteredPickableGroups = filterProjectGroupsByEnvironment(
    pickableGroups,
    filterEnvironmentId,
  );
  const activeProjectOnFilteredMachine =
    filterEnvironmentId === null || activeProjectRef?.environmentId === filterEnvironmentId;

  const projectPickerEntries = hasPopupContent
    ? buildSidebarProjectPickerEntries({
        groups: filteredPickableGroups,
        preferredProjectRef: activeProjectOnFilteredMachine ? activeProjectRef : null,
      })
    : [];
  const projectEntryByKey: ReadonlyMap<string, SidebarProjectPickerEntry> = hasPopupContent
    ? new Map(projectPickerEntries.map((entry) => [entry.group.projectKey, entry] as const))
    : EMPTY_PICKER_ENTRY_MAP;
  const menuEntries = hasPopupContent
    ? projectPickerEntries.filter(
        ({ targetProject }) =>
          !isScratchProject(targetProject, scratchWorkspaceRootFor(targetProject.environmentId)),
      )
    : [];
  const activeProjectEntry =
    activeProjectKey.length > 0 ? (projectEntryByKey.get(activeProjectKey) ?? null) : null;
  const showNewThreadCurrent =
    isHeader &&
    startsThread &&
    (isScratchDraft
      ? canStartScratch
      : resolvedProjectTitle !== null &&
        (filterEnvironmentId === null ||
          activeProjectOnFilteredMachine ||
          activeProjectEntry !== null));
  const showNoProjectOption =
    isHeader && canStartScratch && !(isScratchDraft && showNewThreadCurrent);
  const listedMenuEntries = showNewThreadCurrent
    ? menuEntries.filter(({ group }) => group.projectKey !== activeProjectKey)
    : menuEntries;
  const selectedProjectKey =
    !startsThread && activeProjectOnFilteredMachine ? activeProjectKey : "";
  // The active project always leads buildSidebarProjectPickerEntries, so seeding it while closed
  // lets Base UI resolve selectedIndex = 0 before open without building every picker entry.
  const baseKeys: readonly string[] = hasPopupContent
    ? [
        ...(showNewThreadCurrent ? [NEW_THREAD_CURRENT_VALUE] : []),
        ...listedMenuEntries.map(({ group }) => group.projectKey),
        ...(showNoProjectOption ? [NO_PROJECT_VALUE] : []),
        ADD_PROJECT_VALUE,
      ]
    : selectedProjectKey.length > 0
      ? [selectedProjectKey]
      : EMPTY_STRING_LIST;

  // Pinning from a row keeps rows in place while the picker is open; filter changes re-seed order.
  const orderWhileOpenKey = filterEnvironmentId === null ? "all" : String(filterEnvironmentId);
  const orderedKeys = useOrderWhileOpen(
    baseKeys,
    (key) => `${orderWhileOpenKey}:${key}`,
    hasPopupContent,
  );

  const labelForKey = (key: string) =>
    key === ADD_PROJECT_VALUE
      ? gt`Add project`
      : key === NO_PROJECT_VALUE
        ? gt`No project`
        : key === NEW_THREAD_CURRENT_VALUE
          ? gt`New thread in ${{ project: triggerLabel }}`
          : (projectEntryByKey.get(key)?.group.displayName ?? key);

  const pickerSearch = hasPopupContent ? pickerQuery.trim().normalize("NFC") : "";
  const filteredKeys =
    !hasPopupContent || pickerSearch.length === 0
      ? orderedKeys
      : orderedKeys.filter((key) => {
          if (key === ADD_PROJECT_VALUE) return false;
          if (key === NEW_THREAD_CURRENT_VALUE || key === NO_PROJECT_VALUE) {
            return baseFilter.contains(labelForKey(key).normalize("NFC"), pickerSearch);
          }
          const entry = projectEntryByKey.get(key);
          return (
            entry !== undefined &&
            baseFilter.contains(entry.group.displayName.normalize("NFC"), pickerSearch)
          );
        });
  const selectedKey =
    !startsThread && selectedProjectKey.length > 0 && orderedKeys.includes(selectedProjectKey)
      ? selectedProjectKey
      : null;
  const initialSelectedIndex =
    hasPopupContent && selectedKey !== null ? orderedKeys.indexOf(selectedKey) : -1;
  const pinShortcutLabel = hasPopupContent
    ? shortcutLabelForCommand(keybindings, "thread.pin")
    : null;

  const commitSelection = (key: string) => {
    setPickerOpen(false);
    setPickerQuery("");
    combobox.clearHighlight();
    if (key === ADD_PROJECT_VALUE) {
      onOpenAddProject();
      return;
    }
    if (key === NO_PROJECT_VALUE) {
      void onStartScratch?.(filterEnvironmentId);
      return;
    }
    if (key === NEW_THREAD_CURRENT_VALUE) {
      if (isScratchDraft) {
        void onStartScratch?.(filterEnvironmentId);
      } else if (filterEnvironmentId !== null && activeProjectEntry) {
        onSelectProject(activeProjectEntry.targetProject);
      } else {
        onNewThreadInCurrentProject?.();
      }
      return;
    }
    const entry = projectEntryByKey.get(key);
    if (!entry || (!startsThread && key === selectedProjectKey)) {
      return;
    }
    // A chosen computer wins over moving to one with a ready provider.
    onSelectProject(
      filterEnvironmentId === null
        ? readNewThreadProject(entry.targetProject)
        : entry.targetProject,
    );
  };

  const listExtraData = {
    // The badges follow the filtered list.
    showProjectEnvironments: projectGroupsSpanEnvironments(filteredPickableGroups),
    primaryEnvironmentId,
    environmentMachineById,
    pinShortcutLabel,
    pickableGroups,
  };

  return (
    <Combobox
      items={orderedKeys}
      filteredItems={filteredKeys}
      autoHighlight
      virtualized
      itemToStringLabel={labelForKey}
      open={pickerOpen}
      onItemHighlighted={(key, eventDetails) => {
        combobox.onItemHighlighted(pickerOpen, key, eventDetails);
      }}
      onOpenChange={(open) => {
        setPickerOpen(open);
        if (open) setPopupMounted(true);
        setPickerQuery("");
        if (!open) combobox.clearHighlight();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) setPopupMounted(false);
      }}
      value={selectedKey}
      onValueChange={(key) => {
        if (!key) return;
        commitSelection(key);
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <ComboboxTrigger
              render={
                trigger ?? (
                  <InlineButton
                    tone="picker"
                    data-draft-project-trigger=""
                    className="pointer-events-auto min-w-0 max-w-full align-baseline"
                  />
                )
              }
              // A combobox is named only by attributes, never by the project name inside it.
              aria-label={triggerAriaLabel ?? triggerLabel}
            />
          }
        >
          {children ?? <DraftProjectName value={triggerLabel} singleLine />}
        </TooltipTrigger>
        {resolvedTooltip !== null && !pickerOpen ? (
          <TooltipPopup side="top" dir={textDirection(resolvedTooltip)}>
            {resolvedTooltip}
          </TooltipPopup>
        ) : null}
      </Tooltip>
      <ComboboxPopup
        align={align}
        className="w-72 overflow-hidden"
        render={<TooltipScrollDismissArea holdPositionOnExit />}
      >
        <ComboboxSearchInput
          aria-label={gt`Search projects`}
          placeholder={gt`Search projects...`}
          value={pickerQuery}
          onChange={(event) => setPickerQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            const highlighted = combobox.getHighlightedKey();
            const group = highlighted ? projectEntryByKey.get(highlighted)?.group : undefined;
            if (group && canPinProjectGroup(group) && isProjectPinShortcut(event, keybindings)) {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) toggleProjectGroupPin(group);
            }
          }}
        />
        <EnvironmentFilterChips
          qualifyingEnvironmentIds={qualifyingEnvironmentIds}
          environmentLabelById={environmentLabelById}
          environmentMachineById={environmentMachineById}
        />
        <ComboboxEmpty>
          <T>No matching projects.</T>
        </ComboboxEmpty>
        <VirtualizedComboboxList
          items={filteredKeys}
          controller={combobox}
          extraData={listExtraData}
          initialSelectedIndex={initialSelectedIndex}
          searchQuery={pickerQuery}
          renderItem={(key, index) => {
            const label = labelForKey(key);
            const entry = projectEntryByKey.get(key);
            return (
              <ComboboxItem
                key={key}
                index={index}
                aria-posinset={index + 1}
                aria-setsize={filteredKeys.length}
                hideIndicator
                value={key}
              >
                {key === ADD_PROJECT_VALUE ? (
                  <FolderPlusIcon className="size-4 shrink-0" />
                ) : key === NO_PROJECT_VALUE ? (
                  <SquarePenIcon className="size-4 shrink-0" />
                ) : key === NEW_THREAD_CURRENT_VALUE ? (
                  activeProjectEntry ? (
                    <ProjectFavicon
                      project={activeProjectEntry.group}
                      fallbackProjects={groupIconFallbacks(
                        activeProjectEntry.group.memberProjects,
                        activeProjectEntry.group,
                      )}
                      className="size-4 shrink-0"
                      defer
                    />
                  ) : (
                    <SquarePenIcon className="size-4 shrink-0" />
                  )
                ) : entry ? (
                  <ProjectFavicon
                    project={entry.group}
                    fallbackProjects={groupIconFallbacks(entry.group.memberProjects, entry.group)}
                    className="size-4 shrink-0"
                    defer
                  />
                ) : null}
                <SharedTooltipTrigger
                  render={<span className="min-w-0 flex-1 text-sm" />}
                  label={label}
                >
                  <DraftProjectName value={label} />
                </SharedTooltipTrigger>
                {entry && canPinProjectGroup(entry.group) ? (
                  <ProjectPinButton
                    name={entry.group.displayName}
                    pinned={entry.group.pinned}
                    shortcutLabel={pinShortcutLabel}
                    onToggle={() => toggleProjectGroupPin(entry.group)}
                  />
                ) : null}
                {entry?.group.offline ? <ProjectOfflineLabel /> : null}
                {entry && showProjectEnvironments ? (
                  <ProjectEnvironmentBadge
                    group={entry.group}
                    primaryEnvironmentId={primaryEnvironmentId}
                    machineByEnvironmentId={environmentMachineById}
                  />
                ) : null}
              </ComboboxItem>
            );
          }}
        />
      </ComboboxPopup>
    </Combobox>
  );
}

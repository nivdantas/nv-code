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
import { FolderIcon, FolderPlusIcon, ListTreeIcon } from "lucide-react";
import { useAtomValue } from "@effect/atom-react";
import { useRef, useState } from "react";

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
import type { HomeOrchestrator } from "~/nv/orchestrator/useHomeOrchestrator";
import { BotAvatar } from "../bot/BotAvatar";
import { ProjectEnvironmentBadge } from "../ProjectEnvironmentBadge";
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

const ORCHESTRATOR_VALUE = "orchestrator";
const NO_PROJECT_VALUE = "no-project";
const ADD_PROJECT_VALUE = "add-project";

const EMPTY_STRING_LIST: readonly string[] = [];
const EMPTY_PICKER_ENTRY_MAP: ReadonlyMap<string, SidebarProjectPickerEntry> = new Map();

interface DraftHeroHeadlineProps {
  readonly draftId: DraftId | null;
  readonly activeProjectRef: ScopedProjectRef | null;
  readonly activeProjectTitle: string | null;
  readonly homeOrchestrator: HomeOrchestrator;
}

export function DraftHeroHeadline({
  draftId,
  activeProjectRef,
  activeProjectTitle,
  homeOrchestrator,
}: DraftHeroHeadlineProps) {
  const gt = useGT();
  const projects = useProjects();
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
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
  const hasResolvedProject = activeProjectTitle !== null;
  const canChooseProject = pickableGroups.some((group) =>
    group.memberProjects.some(isPickableProjectMember),
  );
  const { orchestratorId, targetId, selectTarget } = homeOrchestrator;
  const shouldShowProjectMenu = canChooseProject || orchestratorId !== null;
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

  const showScratchHeading = isScratchDraft || targetId !== null;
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
  const selectProject = async (project: (typeof projects)[number]) => {
    if (!draftId) {
      return;
    }
    pendingScratchRef.current = null;
    selectTarget(draftId, "project");
    if (!moveDraftToProject(draftId, project)) {
      const projectRef = scopeProjectRef(project.environmentId, project.id);
      const group = useComposerDraftStore.getState().getDraftSession(draftId)?.group;
      const opened = await (group
        ? openProjectDraft(projectRef, { group })
        : openProjectDraft(projectRef));
      if (opened) selectTarget(opened.draftId, "project");
    }
  };
  const draftEnvironmentId = useComposerDraftStore((store) =>
    draftId ? (store.getDraftSession(draftId)?.environmentId ?? null) : null,
  );
  const startScratch = async (
    forcedEnvironmentId: EnvironmentId | null = null,
  ): Promise<boolean> => {
    const scratchEnvironment = forcedEnvironmentId ?? scratchTargetEnvironmentId;
    if (scratchEnvironment === null || (forcedEnvironmentId === null && isScratchDraft)) {
      return false;
    }
    const request = Symbol("scratch");
    pendingScratchRef.current = request;
    const requestedTarget = draftTargetKey();
    const project = await openScratchProject(scratchEnvironment);
    if (!project || pendingScratchRef.current !== request || draftTargetKey() !== requestedTarget) {
      return false;
    }
    pendingScratchRef.current = null;
    await selectProject(project);
    return true;
  };

  const projectSelector = shouldShowProjectMenu ? (
    <DraftHeroProjectPicker
      pickableGroups={pickableGroups}
      activeProjectRef={activeProjectRef}
      activeProjectKey={activeProjectKey}
      resolvedProjectTitle={resolvedProjectTitle}
      isScratchDraft={isScratchDraft}
      orchestratorId={orchestratorId}
      targetId={targetId}
      showProjectEnvironments={showProjectEnvironments}
      primaryEnvironmentId={primaryEnvironmentId}
      environmentLabelById={environmentLabelById}
      environmentMachineById={environmentMachineById}
      draftEnvironmentId={draftEnvironmentId}
      keybindings={keybindings}
      scratchWorkspaceRootFor={scratchWorkspaceRootFor}
      scratchEnvironmentId={scratchEnvironmentId}
      onSelectProject={selectProject}
      onSelectOrchestrator={() => {
        if (draftId === null) return;
        pendingScratchRef.current = null;
        selectTarget(draftId, "orchestrator");
      }}
      onSelectNoProject={(environmentId) => {
        if (draftId === null) return;
        if (isScratchDraft && environmentId === activeProjectRef?.environmentId) {
          pendingScratchRef.current = null;
          selectTarget(draftId, "project");
        } else {
          void startScratch(environmentId);
        }
      }}
      onReselectActiveProject={() => {
        if (draftId === null) return;
        pendingScratchRef.current = null;
        selectTarget(draftId, "project");
      }}
      onOpenAddProject={openAddProject}
    />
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

  if (isScratchDraft && isTriageDraftPrompt) {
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
      {hasResolvedProject && !showScratchHeading ? (
        <DraftHeroProjectHeading projectName={resolvedProjectTitle ?? gt`Choose a project`}>
          {projectSelector}
        </DraftHeroProjectHeading>
      ) : (
        <h1 className="w-full text-center font-normal text-2xl text-foreground tracking-tight sm:text-3xl">
          {showScratchHeading ? (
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
      {scratchWorkspaceRoot === null && targetId === null ? null : (
        <p className="mt-2 flex h-6 w-full items-center justify-center text-sm">
          {showScratchHeading ? projectSelector : orStartWithoutProject}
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

function DraftHeroProjectPicker({
  pickableGroups,
  activeProjectRef,
  activeProjectKey,
  resolvedProjectTitle,
  isScratchDraft,
  orchestratorId,
  targetId,
  showProjectEnvironments,
  primaryEnvironmentId,
  environmentMachineById,
  environmentLabelById,
  draftEnvironmentId,
  keybindings,
  scratchWorkspaceRootFor,
  scratchEnvironmentId,
  onSelectProject,
  onSelectOrchestrator,
  onSelectNoProject,
  onReselectActiveProject,
  onOpenAddProject,
}: {
  readonly pickableGroups: readonly SidebarProjectSnapshot[];
  readonly activeProjectRef: ScopedProjectRef | null;
  readonly activeProjectKey: string;
  readonly resolvedProjectTitle: string | null;
  readonly isScratchDraft: boolean;
  readonly orchestratorId: HomeOrchestrator["orchestratorId"];
  readonly targetId: HomeOrchestrator["targetId"];
  readonly showProjectEnvironments: boolean;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly environmentLabelById: ReadonlyMap<EnvironmentId, string>;
  readonly draftEnvironmentId: EnvironmentId | null;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly scratchWorkspaceRootFor: (environmentId: EnvironmentId) => string | null;
  readonly scratchEnvironmentId: (fallback: EnvironmentId | null) => EnvironmentId | null;
  readonly onSelectProject: (project: EnvironmentProject) => void;
  readonly onSelectOrchestrator: () => void;
  readonly onSelectNoProject: (environmentId: EnvironmentId) => void;
  readonly onReselectActiveProject: () => void;
  readonly onOpenAddProject: () => void;
}) {
  const gt = useGT();
  const noProjectLabel = gt`No project`;
  const orchestratorLabel = gt`Orchestrator`;
  const triggerLabel =
    targetId !== null
      ? orchestratorLabel
      : isScratchDraft
        ? noProjectLabel
        : (resolvedProjectTitle ?? gt`Choose a project`);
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
  const filteredShowProjectEnvironments = projectGroupsSpanEnvironments(filteredPickableGroups);
  const scratchEnvironmentForNoProject = (() => {
    if (filterEnvironmentId !== null) {
      return scratchWorkspaceRootFor(filterEnvironmentId) === null ? null : filterEnvironmentId;
    }
    return scratchEnvironmentId(activeProjectRef?.environmentId ?? null);
  })();
  const showOrchestratorRow =
    orchestratorId !== null &&
    (filterEnvironmentId === null || filterEnvironmentId === draftEnvironmentId);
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
  const selectedTargetValue =
    targetId !== null
      ? ORCHESTRATOR_VALUE
      : isScratchDraft && activeProjectOnFilteredMachine
        ? NO_PROJECT_VALUE
        : activeProjectOnFilteredMachine
          ? activeProjectKey
          : "";
  // The active project always leads buildSidebarProjectPickerEntries, so seeding it while closed
  // lets Base UI resolve selectedIndex = 0 before open without building every picker entry.
  const baseKeys: readonly string[] = hasPopupContent
    ? [
        ...(showOrchestratorRow ? [ORCHESTRATOR_VALUE] : []),
        ...(scratchEnvironmentForNoProject === null ? [] : [NO_PROJECT_VALUE]),
        ...menuEntries.map(({ group }) => group.projectKey),
        ADD_PROJECT_VALUE,
      ]
    : selectedTargetValue.length > 0
      ? [selectedTargetValue]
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
      : key === ORCHESTRATOR_VALUE
        ? orchestratorLabel
        : key === NO_PROJECT_VALUE
          ? noProjectLabel
          : (projectEntryByKey.get(key)?.group.displayName ?? key);
  const pickerSearch = hasPopupContent ? pickerQuery.trim().normalize("NFC") : "";
  const filteredKeys =
    !hasPopupContent || pickerSearch.length === 0
      ? orderedKeys
      : orderedKeys.filter((key) => {
          if (key === ADD_PROJECT_VALUE) return false;
          return baseFilter.contains(labelForKey(key).normalize("NFC"), pickerSearch);
        });
  const selectedKey =
    selectedTargetValue.length > 0 && orderedKeys.includes(selectedTargetValue)
      ? selectedTargetValue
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
    if (key === ORCHESTRATOR_VALUE) {
      onSelectOrchestrator();
      return;
    }
    if (key === NO_PROJECT_VALUE) {
      if (scratchEnvironmentForNoProject !== null) {
        onSelectNoProject(scratchEnvironmentForNoProject);
      }
      return;
    }
    const entry = projectEntryByKey.get(key);
    if (entry && key === activeProjectKey && activeProjectOnFilteredMachine) {
      onReselectActiveProject();
      return;
    }
    if (entry) {
      // A chosen computer wins over moving to one with a ready provider.
      onSelectProject(
        filterEnvironmentId === null
          ? readNewThreadProject(entry.targetProject)
          : entry.targetProject,
      );
    }
  };

  const listExtraData = {
    showProjectEnvironments: filteredShowProjectEnvironments,
    primaryEnvironmentId,
    environmentMachineById,
    pinShortcutLabel,
    pickableGroups,
    orchestratorId,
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
              render={<InlineButton tone="picker" />}
              // A combobox is named only by attributes, never by the project name inside it.
              aria-label={triggerLabel}
              data-draft-project-trigger=""
              className="pointer-events-auto min-w-0 max-w-full align-baseline"
            />
          }
        >
          {targetId !== null ? <BotAvatar state="idle" size={16} /> : null}
          <DraftProjectName value={triggerLabel} singleLine />
        </TooltipTrigger>
        {resolvedProjectTitle && !isScratchDraft && targetId === null ? (
          <TooltipPopup side="top" dir={textDirection(resolvedProjectTitle)}>
            {resolvedProjectTitle}
          </TooltipPopup>
        ) : null}
      </Tooltip>
      <ComboboxPopup
        align="center"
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
              toggleProjectGroupPin(group);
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
                ) : key === ORCHESTRATOR_VALUE && orchestratorId !== null ? (
                  <BotAvatar state="idle" size={16} />
                ) : key === NO_PROJECT_VALUE ? (
                  <FolderIcon className="size-4 shrink-0" />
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

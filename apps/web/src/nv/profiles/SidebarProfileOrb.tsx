import { T, useGT } from "gt-react";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type RefObject, useRef, useState } from "react";

import { SidebarHeaderIconButton } from "~/components/sidebar/SidebarThreadHeader";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { cn, randomUUID } from "~/lib/utils";
import { type SidebarProfile, useNvStore } from "../nvStore";
import { useActiveSidebarProfile } from "./profileScope";
import { profileColor, SidebarColorChoice } from "./SidebarColorChoice";
import { SIDEBAR_COLORS, type SidebarColor } from "./sidebarColors";

type ProjectChoice = { readonly projectKey: string; readonly displayName: string };

type OrbCssVars = CSSProperties & {
  "--orb-light"?: string;
  "--orb-mid"?: string;
  "--orb-dark"?: string;
  "--orb-ring"?: string;
  "--nv-orb-stagger"?: string;
};

function orbLayerStyle(color: SidebarColor | null): OrbCssVars | undefined {
  if (color === null) return undefined;
  const [light, mid, dark] = SIDEBAR_COLORS[color];
  return { "--orb-light": light, "--orb-mid": mid, "--orb-dark": dark };
}

function orbRingStyle(color: SidebarColor | null): OrbCssVars | undefined {
  if (color === null) return undefined;
  return { "--orb-ring": SIDEBAR_COLORS[color][1] };
}

interface OrbTransition {
  readonly currentKey: string;
  readonly currentColor: SidebarColor | null;
  readonly previousColor: SidebarColor | null;
  readonly generation: number;
}

function AnimatedProfileOrb({
  orbKey,
  color,
  size = "md",
}: {
  orbKey: string;
  color: SidebarColor | null;
  size?: "md" | "sm";
}) {
  const [transition, setTransition] = useState<OrbTransition>(() => ({
    currentKey: orbKey,
    currentColor: color,
    previousColor: null,
    generation: 0,
  }));

  if (transition.currentKey !== orbKey || transition.currentColor !== color) {
    setTransition({
      currentKey: orbKey,
      currentColor: color,
      previousColor: transition.currentColor,
      generation: transition.generation + 1,
    });
  }

  const animating = transition.generation > 0;
  const animKey = `${transition.currentKey}-${transition.generation}`;

  return (
    <span aria-hidden className="nv-profile-orb" data-size={size}>
      {animating ? (
        <span
          key={`ring-${animKey}`}
          className="nv-profile-orb-ripple"
          style={orbRingStyle(transition.currentColor)}
        />
      ) : null}
      <span
        key={animating ? `shell-${animKey}` : "shell-static"}
        className="nv-profile-orb-shell"
        data-animate={animating ? "" : undefined}
      >
        {animating ? (
          <>
            <span
              className="nv-profile-orb-layer"
              data-neutral={transition.previousColor === null ? "" : undefined}
              style={orbLayerStyle(transition.previousColor)}
            />
            <span
              className="nv-profile-orb-layer nv-profile-orb-flood"
              data-neutral={transition.currentColor === null ? "" : undefined}
              style={orbLayerStyle(transition.currentColor)}
            />
          </>
        ) : (
          <span
            className="nv-profile-orb-layer"
            data-neutral={transition.currentColor === null ? "" : undefined}
            style={orbLayerStyle(transition.currentColor)}
          />
        )}
      </span>
    </span>
  );
}

function StaticProfileBall({
  color,
  staggerMs,
}: {
  color: SidebarColor | null;
  staggerMs: number;
}) {
  const style: OrbCssVars = { "--nv-orb-stagger": `${staggerMs}ms` };
  return (
    <span
      aria-hidden
      className="nv-profile-orb nv-profile-orb-item-ball"
      data-size="sm"
      style={style}
    >
      <span className="nv-profile-orb-shell">
        <span
          className="nv-profile-orb-layer"
          data-neutral={color === null ? "" : undefined}
          style={orbLayerStyle(color)}
        />
      </span>
    </span>
  );
}

export function SidebarProfileOrb({
  projects,
  currentProjectKeys,
  onScopeChange,
  onShowAll,
}: {
  projects: readonly ProjectChoice[];
  currentProjectKeys: readonly string[];
  /** Runs before any profile change, since each change swaps the listed threads. */
  onScopeChange: () => void;
  onShowAll: () => void;
}) {
  const gt = useGT();
  const profiles = useNvStore((state) => state.sidebarProfiles);
  const activeProfile = useActiveSidebarProfile();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SidebarProfile | "new" | null>(null);
  const [focusListOnMount, setFocusListOnMount] = useState(false);
  const activeRadioRef = useRef<HTMLButtonElement | null>(null);

  if (profiles.length === 0 && projects.length === 0) return null;

  const activeName = activeProfile ? activeProfile.name : gt`All projects`;
  const activeColor = activeProfile ? profileColor(activeProfile) : null;
  const triggerLabel = gt`Profile: ${{ name: activeName }}`;

  const onSelect = (id: string | null) => {
    onScopeChange();
    useNvStore.getState().selectSidebarProfile(id);
    if (id === null) onShowAll();
  };
  const onSave = (profile: SidebarProfile) => {
    onScopeChange();
    useNvStore.getState().saveSidebarProfile(profile);
  };
  const onRemove = (id: string) => {
    onScopeChange();
    useNvStore.getState().removeSidebarProfile(id);
  };
  const returnToList = () => {
    setFocusListOnMount(true);
    setEditing(null);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen, eventDetails) => {
        if (!nextOpen && eventDetails.reason === "escape-key" && editing !== null) {
          eventDetails.cancel();
          returnToList();
          return;
        }
        setOpen(nextOpen);
        setFocusListOnMount(false);
        if (!nextOpen) setEditing(null);
      }}
    >
      <PopoverTrigger render={<SidebarHeaderIconButton label={triggerLabel} />}>
        <AnimatedProfileOrb orbKey={activeProfile?.id ?? "all"} color={activeColor} size="md" />
      </PopoverTrigger>
      <PopoverPopup
        side="bottom"
        align="start"
        sideOffset={6}
        padding="none"
        collisionAvoidance={{ side: "flip", align: "shift" }}
        initialFocus={() => activeRadioRef.current ?? true}
        finalFocus={(closeType) => closeType === "keyboard"}
      >
        {editing === null ? (
          <SidebarProfileList
            profiles={profiles}
            activeProfileId={activeProfile?.id ?? null}
            canAdd={projects.length > 0}
            activeRadioRef={activeRadioRef}
            focusActiveOnMount={focusListOnMount}
            onSelect={onSelect}
            onEdit={(profile) => setEditing(profile)}
            onAdd={() => setEditing("new")}
          />
        ) : (
          <SidebarProfileEditor
            key={editing === "new" ? "new" : editing.id}
            profile={editing === "new" ? null : editing}
            projects={projects}
            currentProjectKeys={currentProjectKeys}
            onCancel={returnToList}
            onSave={(profile) => {
              onSave(profile);
              returnToList();
            }}
            onRemove={(id) => {
              onRemove(id);
              returnToList();
            }}
          />
        )}
      </PopoverPopup>
    </Popover>
  );
}

function SidebarProfileList({
  profiles,
  activeProfileId,
  canAdd,
  activeRadioRef,
  focusActiveOnMount,
  onSelect,
  onEdit,
  onAdd,
}: {
  profiles: readonly SidebarProfile[];
  activeProfileId: string | null;
  canAdd: boolean;
  activeRadioRef: RefObject<HTMLButtonElement | null>;
  focusActiveOnMount: boolean;
  onSelect: (id: string | null) => void;
  onEdit: (profile: SidebarProfile) => void;
  onAdd: () => void;
}) {
  const gt = useGT();
  const navRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const items: ReadonlyArray<{
    readonly id: string | null;
    readonly name: string;
    readonly color: SidebarColor | null;
    readonly profile: SidebarProfile | null;
  }> = [
    { id: null, name: gt`All projects`, color: null, profile: null },
    ...profiles.map((profile) => ({
      id: profile.id,
      name: profile.name,
      color: profileColor(profile),
      profile,
    })),
  ];

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === activeProfileId),
  );
  const navigableCount = items.length + (canAdd ? 1 : 0);

  const handleNavKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      navRefs.current[(index + 1) % navigableCount]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      navRefs.current[(index - 1 + navigableCount) % navigableCount]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      navRefs.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      navRefs.current[navigableCount - 1]?.focus();
    }
  };

  const addStagger: OrbCssVars = { "--nv-orb-stagger": `${Math.min(items.length, 8) * 28}ms` };

  return (
    <div className="w-56 p-1.5">
      <div className="max-h-72 overflow-y-auto">
        <div role="radiogroup" aria-label={gt`Sidebar profiles`} className="relative">
          <div
            aria-hidden
            className="nv-profile-orb-highlight pointer-events-none absolute inset-x-0 top-0 h-8 rounded-md bg-accent"
            // As tall as a row, which grows with the interface text size.
            style={{ transform: `translateY(${activeIndex * 100}%)` }}
          />
          {items.map((item, index) => {
            const selected = index === activeIndex;
            return (
              <div
                key={item.id ?? "all"}
                className="group/row relative z-10 flex h-8 items-center rounded-md"
              >
                <button
                  ref={(node) => {
                    navRefs.current[index] = node;
                    if (selected) activeRadioRef.current = node;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  autoFocus={focusActiveOnMount && selected}
                  onClick={() => onSelect(item.id)}
                  onKeyDown={(event) => handleNavKeyDown(event, index)}
                  className={cn(
                    "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected
                      ? "text-foreground"
                      : "text-muted-foreground hover:bg-accent/45 hover:text-foreground",
                  )}
                >
                  <StaticProfileBall color={item.color} staggerMs={Math.min(index, 8) * 28} />
                  <span className="truncate">{item.name}</span>
                </button>
                {item.profile ? (
                  <div className="shrink-0 pr-1 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100">
                    <Button
                      type="button"
                      size="icon-micro"
                      variant="ghost-muted"
                      aria-label={gt`Edit ${{ name: item.name }}`}
                      onClick={() => onEdit(item.profile!)}
                    >
                      <PencilIcon aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        <button
          ref={(node) => {
            navRefs.current[items.length] = node;
          }}
          type="button"
          disabled={!canAdd}
          onClick={onAdd}
          onKeyDown={(event) => handleNavKeyDown(event, items.length)}
          className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-muted-foreground outline-none hover:bg-accent/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <span
            aria-hidden
            className="nv-profile-orb-item-ball inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/65"
            style={addStagger}
          >
            <PlusIcon className="size-2.5" />
          </span>
          <span className="truncate">
            <T>New profile</T>
          </span>
        </button>
      </div>
    </div>
  );
}

function SidebarProfileEditor({
  profile,
  projects,
  currentProjectKeys,
  onCancel,
  onSave,
  onRemove,
}: {
  profile: SidebarProfile | null;
  projects: readonly ProjectChoice[];
  currentProjectKeys: readonly string[];
  onCancel: () => void;
  onSave: (profile: SidebarProfile) => void;
  onRemove: (id: string) => void;
}) {
  const gt = useGT();
  const [name, setName] = useState(profile?.name ?? "");
  const [projectKeys, setProjectKeys] = useState(profile?.projectKeys ?? currentProjectKeys);
  const [id] = useState(() => profile?.id ?? randomUUID());
  const [color, setColor] = useState(() =>
    profileColor(profile ?? { id, name: "", projectKeys: [] }),
  );
  const projectChoices = [
    ...projects,
    ...(profile?.projectKeys ?? [])
      .filter((key) => !projects.some(({ projectKey }) => projectKey === key))
      .map((key) => ({ projectKey: key, displayName: gt`Unavailable project` })),
  ];
  const canSave = name.trim().length > 0 && projectKeys.length > 0;

  return (
    <form
      className="flex w-56 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave({ id, name: name.trim(), projectKeys, color });
      }}
    >
      <div className="flex flex-col gap-2.5 p-2.5">
        <div className="flex items-center gap-2">
          <AnimatedProfileOrb orbKey={color} color={color} size="md" />
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder={gt`Profile name`}
            aria-label={gt`Profile name`}
            maxLength={48}
            className="min-w-0 flex-1 bg-transparent text-xs font-medium text-foreground placeholder:text-muted-foreground/70 outline-none"
          />
        </div>
        <SidebarColorChoice legend={gt`Color`} value={color} onChange={setColor} />
      </div>
      <div
        role="group"
        aria-label={gt`Projects`}
        className="max-h-48 overflow-y-auto border-t border-border/60 p-1.5"
      >
        {projectChoices.map(({ projectKey, displayName }) => (
          <label
            key={projectKey}
            className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-accent/50"
          >
            <Checkbox
              checked={projectKeys.includes(projectKey)}
              onCheckedChange={(checked) =>
                setProjectKeys((current) =>
                  checked ? [...current, projectKey] : current.filter((key) => key !== projectKey),
                )
              }
            />
            <span className="truncate">{displayName}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-1 border-t border-border/60 p-1.5">
        {profile ? (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-destructive"
            aria-label={gt`Remove profile`}
            onClick={() => onRemove(profile.id)}
          >
            <Trash2Icon aria-hidden />
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          <Button type="button" size="xs" variant="ghost-muted" onClick={onCancel}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" size="xs" disabled={!canSave}>
            <T>Save</T>
          </Button>
        </div>
      </div>
    </form>
  );
}

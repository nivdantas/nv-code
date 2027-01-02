import { useGT } from "gt-react";

import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";

/** Inbox or project folders: the two ways the sidebar arranges its list. */
export function SidebarViewSwitch() {
  const gt = useGT();
  const byProject = useClientSettings((settings) => settings.boringSidebarEnabled);
  return (
    <div
      role="group"
      aria-label={gt`Sidebar view`}
      className="mx-2 mt-1.5 grid grid-cols-2 rounded-md bg-foreground/6 p-0.5 text-xs"
    >
      {[
        { label: gt({ context: "sidebar view" })`Inbox`, projects: false },
        { label: gt({ context: "sidebar view" })`Projects`, projects: true },
      ].map(({ label, projects }) => (
        <button
          key={label}
          type="button"
          aria-pressed={byProject === projects}
          onClick={() => void updateClientSettings({ boringSidebarEnabled: projects })}
          className="h-6 min-w-0 cursor-pointer truncate rounded-sm px-2 text-sidebar-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-foreground/10 aria-pressed:font-medium aria-pressed:text-sidebar-foreground"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

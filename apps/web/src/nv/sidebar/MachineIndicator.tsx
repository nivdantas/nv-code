import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon, CloudIcon } from "lucide-react";
import type { CSSProperties, SVGProps } from "react";

import { EnvironmentMachineIcon } from "../../components/EnvironmentMachineIcon";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../../components/ui/menu";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { cn } from "../../lib/utils";
import { hostEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { textDirection } from "../../textDirection";
import {
  resolveLocalEnvironmentId,
  useMachineColorChoices,
  useShowMachineNames,
} from "./machineColors";
import {
  assignMachineColors,
  isMachineColorId,
  MACHINE_COLOR_PRESETS,
  machineColorPreset,
  type MachineColorPreset,
} from "./machineColors.logic";

function presetColorStyle(preset: MachineColorPreset): CSSProperties {
  return {
    "--nv-machine-light": preset.light,
    "--nv-machine-dark": preset.dark,
  } as CSSProperties;
}

/** Filled cloud icon for remote machines so the color reads clearly at 14px. */
export function CloudFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M17.5 20H9A8 8 0 1 1 16.4 9h1.1a5.5 5.5 0 1 1 0 11Z" />
    </svg>
  );
}

function ColorSwatch({ preset }: { readonly preset: MachineColorPreset }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-full bg-(--nv-machine-light) dark:bg-(--nv-machine-dark)"
      style={presetColorStyle(preset)}
    />
  );
}

/** Small machine icon shown to the left of a thread title when multiple machines exist. */
export function RowMachineIcon(props: {
  readonly isLocal: boolean;
  readonly machineKind: EnvironmentMachineKind;
  readonly label: string;
  readonly color: MachineColorPreset | null;
  readonly className?: string | undefined;
}) {
  return (
    <SharedTooltipTrigger
      side="top"
      label={props.label}
      render={
        <span
          role="img"
          aria-label={props.label}
          data-nv-machine-icon={props.isLocal ? "local" : "remote"}
          className={cn(
            "inline-flex size-4 shrink-0 items-center justify-center",
            props.isLocal
              ? "text-icon-muted"
              : "text-(--nv-machine-light) dark:text-(--nv-machine-dark)",
            props.className,
          )}
          style={!props.isLocal && props.color ? presetColorStyle(props.color) : undefined}
        />
      }
    >
      {props.isLocal ? (
        <EnvironmentMachineIcon
          aria-hidden
          kind={props.machineKind}
          className="size-3.5 shrink-0"
        />
      ) : (
        <CloudFilledIcon aria-hidden className="size-3.5 shrink-0" />
      )}
    </SharedTooltipTrigger>
  );
}

/** Optional remote machine name shown on the row when "Show machine names" is enabled. */
export function RowMachineName(props: {
  readonly label: string;
  readonly color: MachineColorPreset | null;
}) {
  return (
    <span
      aria-hidden
      data-nv-machine-name=""
      className="max-w-20 shrink-0 truncate text-xs text-(--nv-machine-light) dark:text-(--nv-machine-dark)"
      dir={textDirection(props.label)}
      style={props.color ? presetColorStyle(props.color) : undefined}
    >
      {props.label}
    </span>
  );
}

/** Project filter submenu for choosing remote machine cloud colors and toggling row names. */
export function MachineColorsMenu(props: {
  readonly environments: readonly {
    readonly environmentId: EnvironmentId;
    readonly label: string;
  }[];
  readonly primaryEnvironmentId: EnvironmentId | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const hostEnvironmentId = useAtomValue(hostEnvironmentIdAtom);
  const [choices, setChoice] = useMachineColorChoices();
  const [showNames, setShowNames] = useShowMachineNames();

  if (props.environments.length <= 1) return null;
  const localEnvironmentId = resolveLocalEnvironmentId(
    props.environments,
    props.primaryEnvironmentId,
    hostEnvironmentId,
  );
  const remoteEnvironments = props.environments.filter(
    (environment) => environment.environmentId !== localEnvironmentId,
  );
  if (remoteEnvironments.length === 0) return null;

  const assignedColors = assignMachineColors(
    remoteEnvironments.map((environment) => environment.environmentId),
    choices,
  );

  return (
    <Menu>
      <div className="shrink-0 border-t border-border/70 p-1">
        <MenuTrigger
          render={
            <button
              type="button"
              className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left text-base outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-7 sm:text-sm"
            />
          }
        >
          <CloudIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{gt`Machine colors`}</span>
          <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </MenuTrigger>
      </div>
      <MenuPopup side="right" align="end">
        <MenuCheckboxItem checked={showNames} onCheckedChange={setShowNames}>
          {gt`Show machine names`}
        </MenuCheckboxItem>
        <MenuGroup>
          <MenuGroupLabel>{gt`Cloud color`}</MenuGroupLabel>
          {remoteEnvironments.map((environment) => {
            const currentId = assignedColors.get(environment.environmentId);
            const currentPreset = machineColorPreset(currentId);
            return (
              <MenuSub key={environment.environmentId}>
                <MenuSubTrigger>
                  <ColorSwatch preset={currentPreset} />
                  <span className="min-w-0 truncate" dir={textDirection(environment.label)}>
                    {environment.label}
                  </span>
                </MenuSubTrigger>
                <MenuSubPopup>
                  <MenuRadioGroup
                    value={currentPreset.id}
                    onValueChange={(value) => {
                      if (typeof value === "string" && isMachineColorId(value)) {
                        setChoice(environment.environmentId, value);
                      }
                    }}
                  >
                    {MACHINE_COLOR_PRESETS.map((preset) => (
                      <MenuRadioItem key={preset.id} value={preset.id}>
                        <span className="flex items-center gap-2">
                          <ColorSwatch preset={preset} />
                          {m(preset.label)}
                        </span>
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuSubPopup>
              </MenuSub>
            );
          })}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

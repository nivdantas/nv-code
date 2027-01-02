import { useState } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

/** A `/` menu row: the name alone, with its description beside the row once it is picked out. */
export function SlashMenuLabel({
  name,
  query,
  description,
  showsDescription,
}: {
  readonly name: string;
  readonly query: string;
  readonly description: string;
  readonly showsDescription: boolean;
}) {
  const [label, setLabel] = useState<HTMLElement | null>(null);
  // As in the plain rows, only the picked row mounts a tooltip, and keeps it while it fades.
  const open = showsDescription && description !== "";
  const [popupMounted, setPopupMounted] = useState(false);
  if (open && !popupMounted) setPopupMounted(true);
  const start = query ? name.toLowerCase().indexOf(query.toLowerCase()) : -1;
  const end = start + query.length;
  const text =
    start === -1 ? (
      name
    ) : (
      <>
        {name.slice(0, start)}
        <b className="font-semibold">{name.slice(start, end)}</b>
        {name.slice(end)}
      </>
    );
  const spanProps = {
    dir: "auto",
    className: "min-w-0 flex-1 truncate text-left font-sans text-xs",
  } as const;
  return (
    <>
      {open || popupMounted ? (
        <Tooltip
          open={open}
          onOpenChangeComplete={(opened) => {
            if (!opened) setPopupMounted(false);
          }}
        >
          <TooltipTrigger tabIndex={-1} render={<span ref={setLabel} {...spanProps} />}>
            {text}
          </TooltipTrigger>
          <TooltipPopup
            side="right"
            align="start"
            sideOffset={12}
            anchor={label?.closest('[data-slot="command-item"]') ?? label}
          >
            {description}
          </TooltipPopup>
        </Tooltip>
      ) : (
        <span {...spanProps}>{text}</span>
      )}
      {/* Screen readers still hear it with the name. Touch has no hover, so it shows inline. */}
      {description === "" ? null : (
        <span
          dir="auto"
          className="sr-only pointer-coarse:not-sr-only pointer-coarse:max-w-[55%] pointer-coarse:truncate pointer-coarse:text-secondary-label pointer-coarse:text-xs"
        >
          {description}
        </span>
      )}
    </>
  );
}

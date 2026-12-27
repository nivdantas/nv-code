import type { TimelineWorkEntry } from "~/components/chat/timelineRowContext";
import type { CardProps } from "./cardParts";
import { CommandCard } from "./CommandCard";
import { EditCard } from "./EditCard";

export function isToolCardEntry(entry: TimelineWorkEntry): boolean {
  const type = entry.projectedItem?.item.type;
  return type === "command_execution" || type === "file_change";
}

/** A command or file edit: one header, with its output or diff below when open. */
export function ToolCard(props: CardProps) {
  return props.entry.projectedItem?.item.type === "file_change" ? (
    <EditCard {...props} />
  ) : (
    <CommandCard {...props} />
  );
}

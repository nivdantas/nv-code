import { msg, type Msg } from "gt-react";

import {
  isDefaultThreadDetailsOrder,
  moveThreadDetailsBlock,
  type ThreadDetailsBlockId,
} from "../../components/chat/threadDetailsItems";

const TITLES = { environment: msg("Environment"), usage: msg("Usage") } as const;

type Title = keyof typeof TITLES;

const SECTION_OF_BLOCK: Partial<Record<ThreadDetailsBlockId, Title>> = {
  environment: "environment",
  workspace: "environment",
  openIn: "environment",
  scripts: "environment",
  branch: "environment",
  git: "environment",
  repositories: "environment",
  usage: "usage",
  context: "usage",
  machineLoad: "usage",
};

export interface DetailsSection {
  readonly id: string;
  /** Absent when the block shows its own title (servers, tasks, status map…). */
  readonly title: string | Msg | null;
  readonly blocks: ThreadDetailsBlockId[];
}

/** Groups blocks by section; a section sits where its first block is. */
export function detailsSections(order: ReadonlyArray<ThreadDetailsBlockId>): DetailsSection[] {
  const sections = new Map<string, DetailsSection>();
  for (const block of order) {
    const name = SECTION_OF_BLOCK[block];
    const id = name ?? block;
    const section = sections.get(id);
    if (section) section.blocks.push(block);
    else sections.set(id, { id, title: name ? TITLES[name] : null, blocks: [block] });
  }
  return [...sections.values()];
}

/** A row moves alone inside its section; dropped on another section, it takes the whole section with it. */
export function moveDetailsBlock(
  order: ReadonlyArray<ThreadDetailsBlockId>,
  block: ThreadDetailsBlockId,
  target: ThreadDetailsBlockId,
): ThreadDetailsBlockId[] {
  const sections = detailsSections(order);
  const arranged = sections.flatMap((section) => section.blocks);
  const from = sections.findIndex((section) => section.blocks.includes(block));
  const to = sections.findIndex((section) => section.blocks.includes(target));
  if (from === to) {
    return [...moveThreadDetailsBlock(arranged, block, target)] as ThreadDetailsBlockId[];
  }
  sections.splice(to, 0, ...sections.splice(from, 1));
  const next = sections.flatMap((section) => section.blocks);
  return isDefaultThreadDetailsOrder(next) ? [] : next;
}

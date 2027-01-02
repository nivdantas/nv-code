import { type SidebarListItem, sidebarListItemId } from "../../components/Sidebar.logic";
import type { InboxSectionId } from "./inbox.logic";

/**
 * The height the inbox headings take above each row of a drag's projected list. Headings are not
 * sortable, so the sorting strategy would otherwise move rows over them.
 */
export function inboxHeadingSpace(
  items: readonly SidebarListItem[],
  rects: ReadonlyArray<{ readonly top: number; readonly bottom: number } | undefined>,
  projected: readonly SidebarListItem[],
  sectionOf: ((key: string) => InboxSectionId | undefined) | undefined,
): readonly number[] {
  const space = projected.map(() => 0);
  if (sectionOf === undefined) return space;
  // Measured where the rows rest: the gap above the first row of each section.
  const pending: Array<{ section: InboxSectionId; height: number }> = [];
  let above: { readonly bottom: number } | undefined;
  let last: InboxSectionId | undefined;
  for (const [index, item] of items.entries()) {
    const rect = rects[index];
    if (!rect) continue;
    if (item.kind !== "marker" && item.section === "active") {
      const section = sectionOf(item.key);
      if (section && section !== last && above) {
        pending.push({ section, height: Math.max(0, rect.top - above.bottom - 1) });
      }
      last = section;
    }
    above = rect;
  }
  // A section the drag empties keeps its heading on screen, so its room is still taken.
  for (const [index, item] of projected.entries()) {
    const shelf = item.kind === "marker" && sidebarListItemId(item).endsWith("-header");
    const pastActive = shelf && item.marker !== "pinned-header";
    const section =
      item.kind !== "marker" && item.section === "active" ? sectionOf(item.key) : undefined;
    const upTo = pastActive
      ? pending.length
      : pending.findIndex((heading) => heading.section === section) + 1;
    for (const heading of pending.splice(0, upTo)) space[index]! += heading.height;
  }
  return space;
}

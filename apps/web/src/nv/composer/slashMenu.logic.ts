// The skills-first `/` menu, rebuilt from J3 Code (MIT).
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import type { ComposerCommandItem } from "~/components/chat/ComposerCommandMenu";
import type { MessageResolver } from "~/i18n/messages";

/** How often and how lately each skill was picked, by name. */
export const SlashUsage = Schema.Record(
  Schema.String,
  Schema.Struct({ count: Schema.Number, lastUsed: Schema.Number }),
);
export type SlashUsage = typeof SlashUsage.Type;

export const SLASH_USAGE_KEY = "nv-code:slash-usage:v1";
export const NO_SLASH_USAGE: SlashUsage = {};

export type SlashMenuSection = "skills" | "commands";

export const SLASH_BACK_ID = "menu:back";
const PER_GROUP = 4;
/** The commands offered before anything is typed, in this order. */
const LEADING_COMMANDS = ["model", "clear", "compact", "usage", "usage-limits"];
const WEEK_MS = 7 * 24 * 3600 * 1000;

export function recordSlashUse(usage: SlashUsage, name: string, now: number): SlashUsage {
  return { ...usage, [name]: { count: (usage[name]?.count ?? 0) + 1, lastUsed: now } };
}

/** Uses, halving each week since the last one, down to a tenth. */
function score(usage: SlashUsage, name: string, now: number): number {
  const entry = usage[name];
  return entry ? entry.count * Math.max(0.5 ** ((now - entry.lastUsed) / WEEK_MS), 0.1) : 0;
}

function nameOf(item: ComposerCommandItem): string {
  if (item.type === "skill") return item.skill.name;
  if (item.type === "provider-slash-command") return item.command.name;
  return item.type === "slash-command" ? item.command : "";
}

/** 0: the exact name, 1: starts with the query, 2: contains it, 3: found some other way. */
function rank(item: ComposerCommandItem, query: string): number {
  const name = nameOf(item).toLowerCase();
  // A plugin skill carries the plugin's name: "anthropic-skills:docx".
  const short = name.slice(name.lastIndexOf(":") + 1);
  if (name === query || short === query) return 0;
  if (name.startsWith(query) || short.startsWith(query)) return 1;
  return name.includes(query) ? 2 : 3;
}

const normalizeQuery = (query: string) =>
  query
    .trim()
    .toLowerCase()
    .replace(/^skill:/u, "");

/** The row whose name is what was typed, if any: the only one Enter picks unasked. */
export function findExactSlashItem(
  items: ReadonlyArray<ComposerCommandItem>,
  typed: string,
): ComposerCommandItem | null {
  const query = normalizeQuery(typed);
  if (!query) return null;
  return (
    items.find((item) => nameOf(item).toLowerCase() === query) ??
    items.find((item) => nameOf(item) !== "" && rank(item, query) === 0) ??
    null
  );
}

export interface SlashMenuGroup {
  readonly title: string | null;
  readonly items: ReadonlyArray<ComposerCommandItem>;
}

const sectionEntry = (
  section: SlashMenuSection | null,
  id: string,
  label: string,
): ComposerCommandItem => ({ id, type: "menu-section", section, label, description: "" });

/**
 * A few skills, most used first, then a few commands, and the rest behind an "All…" row.
 * `found` arrives ordered by relevance.
 */
export function arrangeSlashMenu(input: {
  readonly m: MessageResolver;
  readonly found: ReadonlyArray<ComposerCommandItem>;
  /** Lowercase names of the provider's skills: some providers list them as commands too. */
  readonly skillNames: ReadonlySet<string>;
  readonly usage: SlashUsage;
  readonly section: SlashMenuSection | null;
  readonly now: number;
  readonly query: string;
}): SlashMenuGroup[] {
  const { m, usage, section, now } = input;
  const query = normalizeQuery(input.query);
  // Rows show names only, so one found by its description alone would look out of place.
  const byName = input.found.filter((item) => rank(item, query) < 3);
  const items = byName.length > 0 ? byName : input.found;
  const isSkill = (item: ComposerCommandItem) =>
    item.type === "skill" ||
    (item.type === "provider-slash-command" &&
      input.skillNames.has(item.command.name.toLowerCase()));
  const fromPlugin = (item: ComposerCommandItem) => Number(nameOf(item).includes(":"));
  const byRank = (a: ComposerCommandItem, b: ComposerCommandItem) =>
    rank(a, query) - rank(b, query);

  const skills = items.filter(isSkill).toSorted((a, b) => {
    if (query && (byRank(a, b) !== 0 || rank(a, query) >= 2)) return byRank(a, b);
    return (
      score(usage, nameOf(b), now) - score(usage, nameOf(a), now) ||
      fromPlugin(a) - fromPlugin(b) ||
      nameOf(a).localeCompare(nameOf(b))
    );
  });
  // "/model" is both T3's and some providers': the first is enough.
  const seen = new Set<string>();
  const commands = items
    .filter((item) => {
      if (isSkill(item) || seen.has(nameOf(item))) return false;
      seen.add(nameOf(item));
      return true;
    })
    .toSorted(query ? byRank : () => 0);

  const allSkills = m(query ? msg("All matching skills") : msg("All skills"));
  const allCommands = m(query ? msg("All matching commands") : msg("All commands"));
  if (section === "skills" && skills.length > 0) {
    return [{ title: null, items: [sectionEntry(null, SLASH_BACK_ID, allSkills), ...skills] }];
  }
  if (section === "commands" && commands.length > 0) {
    return [{ title: null, items: [sectionEntry(null, SLASH_BACK_ID, allCommands), ...commands] }];
  }

  const leading = query
    ? commands.slice(0, PER_GROUP)
    : commands
        .filter((item) => LEADING_COMMANDS.includes(nameOf(item)))
        .toSorted(
          (a, b) => LEADING_COMMANDS.indexOf(nameOf(a)) - LEADING_COMMANDS.indexOf(nameOf(b)),
        )
        .slice(0, PER_GROUP);
  const groups: SlashMenuGroup[] = [
    {
      title: m(msg("Skills")),
      items: [
        ...skills.slice(0, PER_GROUP),
        ...(skills.length > PER_GROUP ? [sectionEntry("skills", "menu:skills", allSkills)] : []),
      ],
    },
    {
      title: m(msg("Commands")),
      items: [
        ...leading,
        ...(commands.length > leading.length
          ? [sectionEntry("commands", "menu:commands", allCommands)]
          : []),
      ],
    },
  ];
  // Tab takes the first row, so a better named command goes ahead of the skills.
  const [skill, command] = [skills[0], commands[0]];
  if (query && skill && command && byRank(command, skill) < 0) groups.reverse();
  return groups.filter((group) => group.items.length > 0);
}

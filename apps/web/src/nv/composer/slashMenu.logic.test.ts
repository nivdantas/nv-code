import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import type { ComposerCommandItem } from "~/components/chat/ComposerCommandMenu";
import {
  nextComposerMenuIndex,
  resolveComposerMenuActiveItemId,
} from "~/components/chat/composerMenuHighlight";
import {
  arrangeSlashMenu,
  findExactSlashItem,
  recordSlashUse,
  type SlashMenuGroup,
  type SlashMenuSection,
  type SlashUsage,
} from "./slashMenu.logic";

const provider = ProviderDriverKind.make("claudeAgent");
const NOW = Date.UTC(2026, 11, 25);
const DAY = 24 * 3600 * 1000;

const skill = (name: string): ComposerCommandItem => ({
  id: `skill:${name}`,
  type: "skill",
  provider,
  skill: { name, path: `/skills/${name}/SKILL.md`, enabled: true, scope: "user" },
  label: `/${name}`,
  description: "",
});
const command = (name: string): ComposerCommandItem => ({
  id: `command:${name}`,
  type: "provider-slash-command",
  provider,
  command: { name },
  label: `/${name}`,
  description: "",
});

const arrange = (
  found: ReadonlyArray<ComposerCommandItem>,
  options?: {
    usage?: SlashUsage;
    section?: SlashMenuSection;
    query?: string;
    now?: number;
    skillNames?: ReadonlyArray<string>;
  },
) =>
  arrangeSlashMenu({
    m: mSource,
    found,
    skillNames: new Set(options?.skillNames),
    usage: options?.usage ?? {},
    section: options?.section ?? null,
    query: options?.query ?? "",
    now: options?.now ?? NOW,
  });

const labels = (groups: ReadonlyArray<SlashMenuGroup>) =>
  groups.flatMap(({ items }) => items.map((item) => item.label));

const used = (...names: ReadonlyArray<string>) =>
  names.reduceRight<SlashUsage>((usage, name, index) => {
    let next = usage;
    for (let i = 0; i <= index; i++) next = recordSlashUse(next, name, NOW);
    return next;
  }, {});
// Used once to five times, so "ship" leads.
const USAGE = used("commit", "review", "subagent", "resume", "ship");
const SKILLS = ["anthropic-skills:docx", "apex", "commit", "resume", "review", "ship", "subagent"];
const ITEMS = [command("goal"), command("compact"), ...SKILLS.map(skill)];

describe("arrangeSlashMenu", () => {
  it("shows the most used skills, then the usual commands", () => {
    expect(labels(arrange(ITEMS, { usage: USAGE }))).toEqual([
      "/ship",
      "/resume",
      "/subagent",
      "/review",
      "All skills",
      "/compact",
      "All commands",
    ]);
  });

  it("starts alphabetical, plugin skills last, with nothing seeded", () => {
    expect(labels(arrange(ITEMS, { section: "skills" })).slice(1)).toEqual([
      "/apex",
      "/commit",
      "/resume",
      "/review",
      "/ship",
      "/subagent",
      "/anthropic-skills:docx",
    ]);
  });

  it("opens all commands without the skills", () => {
    expect(labels(arrange(ITEMS, { section: "commands" }))).toEqual([
      "All commands",
      "/goal",
      "/compact",
    ]);
  });

  it("keeps a skill the provider lists as a command with the skills", () => {
    const groups = arrange([command("ship"), command("goal")], { skillNames: ["ship"] });
    expect(groups.map(({ title }) => title)).toEqual(["Skills", "Commands"]);
    expect(labels(groups)).toEqual(["/ship", "All commands"]);
  });

  it("puts an often picked skill ahead of an old favourite", () => {
    const later = NOW + 30 * DAY;
    let usage = USAGE;
    for (let i = 0; i < 2; i++) usage = recordSlashUse(usage, "apex", later);
    expect(labels(arrange(ITEMS, { usage, now: later }))[0]).toBe("/apex");
  });

  it("lists a command T3 and the provider share once", () => {
    const items = [command("model"), command("model"), command("goal")];
    expect(labels(arrange(items))).toEqual(["/model", "All commands"]);
  });

  it("adds no row when nothing is hidden", () => {
    expect(labels(arrange([skill("ship")]))).toEqual(["/ship"]);
  });

  it("keeps both groups while typing, four rows at most each", () => {
    const items = [
      ...["jet", "jobs", "join", "json", "jump"].map(command),
      ...["j-a", "j-b", "j-ship", "j-c", "j-resume"].map(skill),
    ];
    const groups = arrange(items, { query: "j", usage: used("j-resume", "j-ship") });
    expect(groups.map(({ title }) => title)).toEqual(["Skills", "Commands"]);
    expect(labels(groups)).toEqual([
      "/j-ship",
      "/j-resume",
      "/j-a",
      "/j-b",
      "All matching skills",
      "/jet",
      "/jobs",
      "/join",
      "/json",
      "All matching commands",
    ]);
  });

  it("drops description-only matches only when a name matches", () => {
    const items = [command("model"), command("btw"), skill("ship")];
    expect(labels(arrange(items, { query: "mo" }))).toEqual(["/model"]);
    expect(labels(arrange(items, { query: "aside" }))).toEqual(["/ship", "/model", "/btw"]);
  });

  it("leads with the fully typed name, in its group and between groups", () => {
    const items = [command("doctor"), skill("doctor-who"), skill("anthropic-skills:docx")];
    expect(labels(arrange(items, { query: "doctor" }))[0]).toBe("/doctor");
    expect(labels(arrange(items, { query: "docx" }))[0]).toBe("/anthropic-skills:docx");
  });
});

describe("slash menu selection", () => {
  const rows = [{ id: "menu:back" }, { id: "a" }, { id: "b" }];
  const selected = (selectsFirst: boolean, highlightedItemId: string | null = null) =>
    resolveComposerMenuActiveItemId({
      items: rows,
      highlightedItemId,
      currentSearchKey: "key",
      highlightedSearchKey: "key",
      selectsFirst,
    });

  it("picks nothing ahead of the arrows or the pointer", () => {
    expect(selected(false)).toBeNull();
    expect(selected(false, "b")).toBe("b");
    expect(selected(true)).toBe("menu:back");
  });

  it("starts at the first entry past the back row, then wraps", () => {
    expect(nextComposerMenuIndex(rows, null, "ArrowDown")).toBe(1);
    expect(nextComposerMenuIndex(rows.slice(1), null, "ArrowDown")).toBe(0);
    expect(nextComposerMenuIndex(rows, null, "ArrowUp")).toBe(2);
    expect(nextComposerMenuIndex(rows, "b", "ArrowDown")).toBe(0);
  });

  it("lets Enter pick only a name typed in full", () => {
    const items = [skill("ship-it"), skill("ship"), skill("anthropic-skills:docx")];
    expect(findExactSlashItem(items, "ship")?.id).toBe("skill:ship");
    expect(findExactSlashItem(items, "docx")?.id).toBe("skill:anthropic-skills:docx");
    expect(findExactSlashItem(items, "shi")).toBeNull();
    expect(findExactSlashItem(items, "")).toBeNull();
  });
});

#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot fork tool; synchronous Node APIs keep it small.
// Re-applies NV-CODE's own translations after `vp run i18n:generate`, so a rebase can take
// upstream's catalogs as they are. Translations are keyed by their English source text, so one
// overlay serves every app that shows the string.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const readJson = (file: string) => JSON.parse(NodeFS.readFileSync(file, "utf8"));

const overlay: Record<string, Record<string, string | ReadonlyArray<unknown>>> = readJson(
  NodePath.join(root, "apps/web/src/nv/i18n/translations.json"),
);

/** A catalog entry as text, with each variable as `{name}`; null for entries with markup. */
function entryText(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (!Array.isArray(entry)) return null;
  const parts = entry.map((part: unknown) =>
    typeof part === "string"
      ? part
      : Array.isArray(part) && part.length === 1 && typeof part[0] === "string"
        ? `{${part[0]}}`
        : null,
  );
  return parts.includes(null) ? null : parts.join("");
}

/** What an overlay key names: the entry's text, or its JSON when it has plurals or markup. */
const sourceKey = (entry: unknown) => entryText(entry) ?? JSON.stringify(entry);

function textEntry(text: string): Array<string | [string]> {
  return text
    .split(/(\{\w+\})/u)
    .filter((part) => part !== "")
    .map((part): string | [string] => (/^\{\w+\}$/u.test(part) ? [part.slice(1, -1)] : part));
}

for (const app of ["web", "mobile"]) {
  const catalogs = NodePath.join(root, "apps", app, "src/i18n/translations");
  const english: Record<string, unknown> = readJson(NodePath.join(catalogs, "en.json"));
  for (const [locale, translations] of Object.entries(overlay)) {
    const file = NodePath.join(catalogs, `${locale}.json`);
    const catalog: Record<string, unknown> = readJson(file);
    let applied = 0;
    for (const [key, entry] of Object.entries(english)) {
      const source = sourceKey(entry);
      // Only fill strings still in English, so an upstream translation always wins.
      if (sourceKey(catalog[key]) !== source) continue;
      // `Build [7336bcbb8f716dea]` names one entry, where the same English means other things too.
      const name = [`${source} [${key}]`, source].find((each) => Object.hasOwn(translations, each));
      const translation = name === undefined ? undefined : translations[name];
      if (translation === undefined || translation === source) continue;
      catalog[key] =
        typeof entry === "string" || typeof translation !== "string"
          ? translation
          : textEntry(translation);
      applied++;
    }
    if (applied > 0) NodeFS.writeFileSync(file, `${JSON.stringify(catalog, null, 2)}\n`);
    console.log(`${app} ${locale}: ${applied} NV-CODE translations applied`);
  }
}

import type { NvSourceUpdate } from "@t3tools/contracts/nv/sourceUpdate";

/** The first message of the thread that finishes a nightly merge. Like all prompts, in English. */
export function mergeTask({ blocked, branch }: NvSourceUpdate): string | null {
  if (blocked === null) return null;
  const { version, reason, files, output } = blocked;
  const list = files.map((file) => `- \`${file}\``);
  const problem =
    reason === "conflicts"
      ? [
          `Merging the upstream nightly v${version} into NV-CODE stopped at conflicts. This checkout is on the branch \`${branch}\`, with the merge in progress.`,
          "",
          "Files with conflicts:",
          ...list,
        ]
      : [
          `NV-CODE's merge of the upstream nightly v${version} did not pass its checks. This checkout is on the branch \`${branch}\`.`,
          ...(files.length > 0 ? ["", "Files with changes that are not committed:", ...list] : []),
          "",
          "The end of the output:",
          "~~~",
          output,
          "~~~",
        ];
  return [
    ...problem,
    "",
    "Read `FORK.md` first. It lists what NV-CODE changes in upstream files, and why.",
    "- Keep both sides: upstream's change and NV-CODE's hook. When upstream moved or rewrote the code around a hook, move the hook along.",
    "- Ask me before you drop anything NV-CODE adds, or when the two sides want different behavior.",
    "- Leave `apps/web/src/i18n/translations/*.json` alone. `vp run nv:update finish` writes them.",
    '- Stage your changes, then follow "Taking upstream updates" in `FORK.md` from step 3.',
    "",
    "Commit with `git commit --no-edit` only once all of that passes, because the app builds the update as soon as the merge is committed. If the code was fine and only the check has to run again, run `vp run nv:update prepare`. Do not push.",
  ].join("\n");
}

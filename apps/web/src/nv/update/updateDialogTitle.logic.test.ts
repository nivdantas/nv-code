import { mSource } from "gt-react";
import { expect, it } from "vite-plus/test";

import { updateDialogTitle } from "./updateDialogTitle.logic";

it("names one or two update targets, then falls back to a general prompt", () => {
  expect(updateDialogTitle(["Claude Code"], mSource)).toBe("Update Claude Code?");
  expect(updateDialogTitle(["T3 Code", "Claude Code"], mSource)).toBe(
    "Update T3 Code and Claude Code?",
  );
  expect(updateDialogTitle(["T3 Code", "Claude Code", "Codex"], mSource)).toBe(
    "Install the updates?",
  );
});

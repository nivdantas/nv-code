import { expect, it } from "vite-plus/test";

import { withOpenCodeListTool } from "./listTools.ts";

it.each([
  [undefined, "todo"],
  ["media_blob, machines", "media_blob,machines,todo"],
  ["all,-todo", "all,-todo"],
])("turns OpenCode's list tool on beside the flags %s, unless they name it", (flags, expected) => {
  expect(withOpenCodeListTool({ OPENCODE_FLAGS: flags }).OPENCODE_FLAGS).toBe(expected);
});

// oxlint-disable effecttsgo/node-builtin-import -- Vite plugins run outside the Effect runtime.
import * as NodePath from "node:path";
import { normalizePath, type Plugin } from "vite-plus";

const source = normalizePath(NodePath.join(import.meta.dirname, "../src"));
const icons = `${source}/nv/icons/interfaceIcons.ts`;

/**
 * Sends the app's "lucide-react" imports to NV-CODE's Phosphor drawings. Saved project icons can
 * name any Lucide icon, so their catalog keeps the real package.
 */
export function interfaceIconsPlugin(): Plugin {
  return {
    name: "nv-code:interface-icons",
    enforce: "pre",
    resolveId(id, importer) {
      if (id !== "lucide-react" || !importer?.startsWith(`${source}/`)) return;
      if (importer === icons || importer.endsWith("/lib/lucideIconByName.ts")) return;
      return icons;
    },
  };
}

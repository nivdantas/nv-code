import { FileDiff } from "@pierre/diffs/react";
import { useMessages } from "gt-react";
import type { ReactNode } from "react";
import { useRenderedAppearance } from "../../hooks/useTheme";
import { getRenderablePatch, useDiffThemeName } from "../../lib/diffRendering";
import diffThemeCss from "../../lib/diffTheme.css?inline";
import { PREFERRED_HIGHLIGHTER } from "../../lib/syntaxHighlighting";
import { DiffWorkerPoolProvider } from "~/components/DiffWorkerPoolProvider";

/** A card's diff with syntax colors and line numbers, or `fallback` when it cannot be parsed. */
export default function ToolCardDiff(props: {
  cacheScope: string;
  fileName: string;
  patch: string;
  numbered: boolean;
  wrap: boolean;
  fallback: ReactNode;
}) {
  const m = useMessages();
  const appearance = useRenderedAppearance();
  const theme = useDiffThemeName(appearance);
  const patch = getRenderablePatch(props.patch, props.cacheScope, undefined, m);
  if (patch?.kind !== "files") return props.fallback;
  return (
    <DiffWorkerPoolProvider>
      {patch.files.map((fileDiff) => (
        <FileDiff
          key={fileDiff.name}
          fileDiff={fileDiff}
          options={{
            diffStyle: "unified",
            // The card names one file; a patch over several needs each one named.
            disableFileHeader: patch.files.length === 1,
            // Snippets carry no position in the file, so their line numbers would be made up.
            disableLineNumbers: !props.numbered,
            overflow: props.wrap ? "wrap" : "scroll",
            hunkSeparators: "simple",
            theme,
            themeType: appearance,
            preferredHighlighter: PREFERRED_HIGHLIGHTER,
            unsafeCSS: diffThemeCss,
          }}
        />
      ))}
    </DiffWorkerPoolProvider>
  );
}

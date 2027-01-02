import {
  resolveViewedImageAsset,
  type ViewedImage,
} from "@t3tools/client-runtime/work-log/presentation";
import { use } from "react";

import { ChatMarkdownAssetImage } from "~/components/chat/ChatMarkdownMedia";
import { workGroupImageGallery } from "~/components/chat/markdownImageGallery";
import { TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { useViewedImageItems } from "~/components/chat/TimelineWorkGroupRows";

const SHOWN = 4;

// A fixed box, so a row keeps its height while its thumbnails load.
const THUMBNAIL_STYLE = {
  width: "2.25rem",
  maxWidth: "none",
  height: "1.375rem",
  maxHeight: "none",
  minHeight: 0,
} as const;

/** The images the agent read, small enough to share the line of the work that read them. */
export function ViewedImageThumbnails({ images }: { images: ReadonlyArray<ViewedImage> }) {
  const { threadRef, workspaceRoot, onImageExpand } = use(TimelineRowCtx);
  // Every image of the row, so a thumbnail opens those past the four shown too.
  const gallery = useViewedImageItems(images.map(({ path }) => path));
  if (!threadRef) return null;
  return (
    <div data-image-strip="" className="flex h-5.5 shrink-0 justify-end gap-1">
      {images.slice(-SHOWN).map(({ path, dimensions }) => {
        const image = resolveViewedImageAsset(path, {
          threadId: threadRef.threadId,
          workspaceRoot,
        });
        return image ? (
          <ChatMarkdownAssetImage
            key={path}
            environmentId={threadRef.environmentId}
            resource={image.resource}
            alt={image.alt}
            srcFragment={image.srcFragment}
            knownSize={dimensions}
            workspaceRoot={workspaceRoot}
            hideUnavailable
            style={THUMBNAIL_STYLE}
            className="rounded-sm object-cover object-top"
            onImageExpand={(preview) =>
              onImageExpand(workGroupImageGallery(gallery, path, preview))
            }
          />
        ) : null;
      })}
    </div>
  );
}

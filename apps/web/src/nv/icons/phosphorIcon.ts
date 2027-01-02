import type { LucideIcon, LucideProps } from "lucide-react";
import { createElement, forwardRef } from "react";

interface PhosphorDrawing {
  readonly regular: string;
  readonly bold?: string;
  readonly fill?: string;
  readonly transform?: string;
}

/** A Phosphor drawing that takes Lucide's props and keeps its class names. */
export function phosphorIcon(name: string, drawing: PhosphorDrawing): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, LucideProps>(function PhosphorIcon(
    {
      color = "currentColor",
      size = 24,
      strokeWidth = 2,
      absoluteStrokeWidth: _absolute,
      className,
      children,
      ...rest
    },
    ref,
  ) {
    const labelled =
      children != null ||
      "role" in rest ||
      "title" in rest ||
      Object.keys(rest).some((key) => key.startsWith("aria-"));
    const d =
      (className && /(?:^|\s)fill-(?!none)/.test(className) ? drawing.fill : undefined) ??
      (Number(strokeWidth) > 2 ? drawing.bold : undefined) ??
      drawing.regular;
    return createElement(
      "svg",
      {
        ref,
        xmlns: "http://www.w3.org/2000/svg",
        width: size,
        height: size,
        viewBox: "0 0 256 256",
        fill: color,
        className: `nv-phosphor lucide lucide-${name}${className ? ` ${className}` : ""}`,
        ...(labelled ? {} : { "aria-hidden": "true" }),
        ...rest,
      },
      createElement("path", { d, transform: drawing.transform }),
      children,
    );
  });
  Icon.displayName = name;
  return Icon;
}

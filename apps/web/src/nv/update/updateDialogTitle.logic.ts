import { msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";

/** Names one or two update targets in the title instead of counting machines. */
export function updateDialogTitle(names: ReadonlyArray<string>, resolve: MessageResolver): string {
  const [name, other] = names;
  if (name === undefined || names.length > 2) return resolve(msg("Install the updates?"));
  return other === undefined
    ? resolve(msg`Update ${{ name }}?`)
    : resolve(msg`Update ${{ name }} and ${{ other }}?`);
}

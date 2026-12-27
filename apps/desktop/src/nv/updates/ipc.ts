import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as DesktopIpc from "../../ipc/DesktopIpc.ts";
import { NV_GO_BACK_CHANNEL } from "./channel.ts";
import { NvUpdates } from "./NvUpdates.ts";

export const goBackToPreviousVersion = DesktopIpc.makeIpcMethod({
  channel: NV_GO_BACK_CHANNEL,
  payload: Schema.Void,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.nv.goBackToPreviousVersion")(function* () {
    const updates = yield* Effect.serviceOption(NvUpdates);
    return Option.isSome(updates)
      ? yield* updates.value.goBack
      : "This app does not keep a previous version.";
  }),
});

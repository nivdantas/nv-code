import { TakoAvatar } from "~/nv/tako/TakoAvatar";
import type { BotAvatarState } from "./botStatus";

/** NV-CODE's only Bot is the Orchestrator, and Tako is its face. */
export function BotAvatar(props: { state: BotAvatarState; size: number; live?: boolean }) {
  return <TakoAvatar state={props.state} size={props.size} live={props.live} />;
}

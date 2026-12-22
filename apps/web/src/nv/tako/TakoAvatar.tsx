import type { BotAvatarState } from "~/components/bot/botStatus";
import { cn } from "~/lib/utils";
import { PET_GRIDS } from "./pets";
import { useTakoSprites } from "./useTakoSprites";

const FACES: Record<BotAvatarState, string> = {
  idle: "open",
  working: "wide",
  waiting: "alert",
  blocked: "sleepy",
};

// Tako's body inside its grid, which leaves room around it for sparkles.
const BODY_COLS = 38;
const BODY_CENTER_ROW = 17;

/** Tako as the Orchestrator's icon, with a face per state. It hops once when `live` starts. */
export function TakoAvatar(props: {
  readonly state: BotAvatarState;
  readonly size: number;
  readonly live?: boolean | undefined;
}) {
  const { sprites } = useTakoSprites();
  const { state, size } = props;
  const px = size / BODY_COLS;
  const { cols, rows } = PET_GRIDS.tako;
  return (
    <span
      key={state}
      aria-hidden
      data-nv-tako-avatar={state}
      className={cn("block shrink-0 bg-no-repeat", props.live && "nv-tako-hop")}
      style={{
        width: size,
        height: size,
        backgroundImage: `${sprites.tako[FACES[state]]}, ${sprites.tako.stand}`,
        backgroundSize: `${cols * px}px ${rows * px}px`,
        backgroundPosition: `${((BODY_COLS - cols) / 2) * px}px ${size / 2 - BODY_CENTER_ROW * px}px`,
      }}
    />
  );
}

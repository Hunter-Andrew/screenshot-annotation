// The tier as a window sees it (Microsoft Store ticket 08): read when the window opens, then kept current by
// the platform's change event. Rust decides it; nothing here does.

import { useEffect, useState } from "react";
import type { PlatformBridge, TierStatus } from "../platform/bridge";

type TierBridge = Pick<PlatformBridge, "getTier" | "onTierChanged">;

/** The tier, live; null until the first answer (treat that as "not limited yet", never as Free). */
export function useTier(bridge: TierBridge, log: (message: string) => void): TierStatus | null {
  const [status, setStatus] = useState<TierStatus | null>(null);
  useEffect(() => {
    let alive = true;
    let newer = false;
    let off: (() => void) | undefined;
    void bridge
      .onTierChanged((next) => {
        if (!alive) return;
        newer = true;
        setStatus(next);
      })
      .then((unsubscribe) => (alive ? (off = unsubscribe) : unsubscribe()));
    bridge.getTier().then(
      (now) => alive && !newer && setStatus(now),
      (e) => log(`getTier failed: ${e}`),
    );
    return () => {
      alive = false;
      off?.();
    };
    // `log` is for failures only; a new function each render must not re-subscribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge]);
  return status;
}

/** Whether the tier has the Free tier's limits (the Library cap, the daily limit). */
export function isLimited(status: TierStatus | null): boolean {
  return status?.tier === "free";
}

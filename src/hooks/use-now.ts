import { useEffect, useState } from "react";

import { getServerTime } from "@/lib/clock.functions";
import { clockOffset, serverNow, setClockOffset } from "@/lib/clock";

let synced: Promise<void> | null = null;

/** Measures the device clock against the server's once per page load. */
export function syncClock(): Promise<void> {
  synced ??= (async () => {
    try {
      const sentAt = Date.now();
      const { now } = await getServerTime();
      setClockOffset(clockOffset(now, sentAt, Date.now()));
    } catch {
      // Offline or the request failed: keep the device clock.
    }
  })();
  return synced;
}

/**
 * The current time by the server's clock, ticking. Null on the server and on first render so both
 * render the same.
 */
export function useNow(intervalMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setNow(serverNow());
    void syncClock().then(() => alive && setNow(serverNow()));
    const id = window.setInterval(() => setNow(serverNow()), intervalMs);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}

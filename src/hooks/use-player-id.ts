import { useEffect, useState } from "react";

const KEY = "callit_player_id";

/** A random id for this device. It stands in for the player until wallets are connected. */
export function usePlayerId(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let stored = window.localStorage.getItem(KEY);
    if (!stored) {
      stored = crypto.randomUUID();
      window.localStorage.setItem(KEY, stored);
    }
    setId(stored);
  }, []);
  return id;
}

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cleanName, utcDayStart } from "./names";

export type Me = { name: string; canRename: boolean };
export type BoardRow = {
  rank: number;
  name: string;
  rounds: number;
  total: number;
  average: number;
  best: number;
  isMe: boolean;
};
export type Period = "today" | "all";
export type RenameResult = { ok: true; me: Me } | { ok: false; error: "invalid" | "taken" | "used" | "failed" };

/** The guest's player row; a name like "Teal Gecko 42" is generated the first time. */
export async function ensurePlayer(playerId: string): Promise<Me> {
  const { data, error } = await supabaseAdmin.rpc("ensure_player", { _id: playerId });
  if (error || !data) {
    console.error(error);
    throw new Error("Could not load the player");
  }
  return { name: data.display_name, canRename: data.name_changed_at === null };
}

/** A player may change their name once. */
export async function renamePlayer(playerId: string, input: string): Promise<RenameResult> {
  const name = cleanName(input);
  if (!name) return { ok: false, error: "invalid" };
  const me = await ensurePlayer(playerId);
  if (!me.canRename) return { ok: false, error: "used" };
  if (name === me.name) return { ok: false, error: "taken" };
  const { data, error } = await supabaseAdmin
    .from("players")
    .update({ display_name: name, name_changed_at: new Date().toISOString() })
    .eq("id", playerId)
    .is("name_changed_at", null)
    .select("display_name")
    .maybeSingle();
  if (error) {
    if (error.code === "23505") return { ok: false, error: "taken" };
    console.error(error);
    return { ok: false, error: "failed" };
  }
  if (!data) return { ok: false, error: "used" };
  return { ok: true, me: { name: data.display_name, canRename: false } };
}

/** Top 50 by total score, plus the player's own row when they rank lower. Player ids never leave the server. */
export async function loadLeaderboard(period: Period, playerId: string): Promise<BoardRow[]> {
  const since = period === "today" ? utcDayStart(Date.now()) : 0;
  const { data, error } = await supabaseAdmin.rpc("leaderboard", {
    _since: new Date(since).toISOString(),
    _player: playerId,
  });
  if (error) {
    console.error(error);
    throw new Error("Could not load the leaderboard");
  }
  return (data ?? []).map((row) => ({
    rank: Number(row.rank),
    name: row.display_name,
    rounds: Number(row.rounds),
    total: Number(row.total),
    average: Number(row.average),
    best: Number(row.best),
    isMe: row.is_me,
  }));
}

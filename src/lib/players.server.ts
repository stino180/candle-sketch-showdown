import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cleanName, utcDayStart } from "./names";

/** `wallet` is set once the player signed in with a wallet; then they may rename any time. */
export type Me = { name: string; canRename: boolean; wallet: string | null };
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
  const wallet = (data as { wallet?: string | null }).wallet ?? null;
  return { name: data.display_name, canRename: wallet !== null || data.name_changed_at === null, wallet };
}

/** A guest may change their name once; a wallet player any time. */
export async function renamePlayer(playerId: string, input: string): Promise<RenameResult> {
  const name = cleanName(input);
  if (!name) return { ok: false, error: "invalid" };
  const me = await ensurePlayer(playerId);
  if (!me.canRename) return { ok: false, error: "used" };
  if (name === me.name) return { ok: false, error: "taken" };
  let update = supabaseAdmin
    .from("players")
    .update({ display_name: name, name_changed_at: new Date().toISOString() })
    .eq("id", playerId);
  if (!me.wallet) update = update.is("name_changed_at", null);
  const { data, error } = await update.select("display_name").maybeSingle();
  if (error) {
    if (error.code === "23505") return { ok: false, error: "taken" };
    console.error(error);
    return { ok: false, error: "failed" };
  }
  if (!data) return { ok: false, error: "used" };
  return { ok: true, me: { name: data.display_name, canRename: me.wallet !== null, wallet: me.wallet } };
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

export type LinkResult = { ok: true; me: Me; switched: boolean } | { ok: false; error: "invalid" | "failed" };

/**
 * After a verified wallet sign-in: the wallet's existing player wins (this browser switches to it,
 * bringing along calls made here as a guest); otherwise the current guest becomes the wallet's player.
 * Returns the player id this browser should use.
 */
export async function linkWallet(guest: string, wallet: string): Promise<{ result: LinkResult; playerId: string }> {
  const current = await ensurePlayer(guest);
  const { data: owner, error } = await supabaseAdmin.from("players").select("id").eq("wallet", wallet).maybeSingle();
  if (error) {
    console.error(error);
    return { result: { ok: false, error: "failed" }, playerId: guest };
  }
  if (owner && owner.id === guest) return { result: { ok: true, me: current, switched: false }, playerId: guest };

  if (!owner && current.wallet === null) {
    const { error: linkError } = await supabaseAdmin.from("players").update({ wallet }).eq("id", guest).is("wallet", null);
    if (linkError) {
      console.error(linkError);
      return { result: { ok: false, error: "failed" }, playerId: guest };
    }
    return { result: { ok: true, me: await ensurePlayer(guest), switched: false }, playerId: guest };
  }

  // The wallet already has a player, or this browser belongs to a different wallet.
  let target = owner?.id ?? null;
  if (!target) {
    target = crypto.randomUUID();
    await ensurePlayer(target);
    const { error: linkError } = await supabaseAdmin.from("players").update({ wallet }).eq("id", target);
    if (linkError) {
      console.error(linkError);
      return { result: { ok: false, error: "failed" }, playerId: guest };
    }
  }
  // Calls this browser made as a plain guest move to the wallet's player (except rounds it already played).
  if (current.wallet === null) await moveGuestEntries(guest, target);
  return { result: { ok: true, me: await ensurePlayer(target), switched: true }, playerId: target };
}

async function moveGuestEntries(from: string, to: string): Promise<void> {
  const { data: taken } = await supabaseAdmin.from("entries").select("round_id").eq("player_id", to);
  const skip = new Set((taken ?? []).map((r) => r.round_id));
  const { data: mine } = await supabaseAdmin.from("entries").select("id, round_id").eq("player_id", from);
  const ids = (mine ?? []).filter((e) => !skip.has(e.round_id)).map((e) => e.id);
  if (ids.length === 0) return;
  const { error } = await supabaseAdmin.from("entries").update({ player_id: to }).in("id", ids);
  if (error) console.error(error);
}

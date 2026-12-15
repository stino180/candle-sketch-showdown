import { createFileRoute } from "@tanstack/react-router";

// Says whether the server can reach its Solana devnet RPC (no secrets in the answer).
export const Route = createFileRoute("/api/public/rpc-health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { serverRpcUrl } = await import("@/lib/rpc.server");
        // ?sig=<transaction> also shows what the server reads for that (public) devnet transaction.
        const sig = new URL(request.url).searchParams.get("sig");
        if (sig && /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(sig)) {
          const { loadCommitTx } = await import("@/lib/commit.server");
          try {
            return Response.json({ tx: await loadCommitTx(sig) });
          } catch (error) {
            return Response.json({ error: String(error).slice(0, 200) });
          }
        }
        const custom = Boolean(process.env["SOLANA_RPC_URL"]?.trim());
        try {
          const res = await fetch(serverRpcUrl(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot", params: [] }),
            signal: AbortSignal.timeout(8000),
          });
          const text = await res.text();
          const { rpcIsDevnet } = await import("@/lib/rpc.server");
          const devnet = await rpcIsDevnet();
          return Response.json({
            customRpc: custom,
            devnet,
            status: res.status,
            ok: res.ok && text.includes('"result"') && devnet,
            ...(devnet ? {} : { problem: "The RPC answers, but it is not Solana devnet. Use a devnet URL." }),
            body: text.slice(0, 160),
          });
        } catch (error) {
          return Response.json({ customRpc: custom, ok: false, error: String(error).slice(0, 160) });
        }
      },
    },
  },
});

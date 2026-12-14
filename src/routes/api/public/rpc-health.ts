import { createFileRoute } from "@tanstack/react-router";

// Says whether the server can reach its Solana devnet RPC (no secrets in the answer).
export const Route = createFileRoute("/api/public/rpc-health")({
  server: {
    handlers: {
      GET: async () => {
        const { serverRpcUrl } = await import("@/lib/rpc.server");
        const custom = Boolean(process.env["SOLANA_RPC_URL"]?.trim());
        try {
          const res = await fetch(serverRpcUrl(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot", params: [] }),
            signal: AbortSignal.timeout(8000),
          });
          const text = await res.text();
          return Response.json({ customRpc: custom, status: res.status, ok: res.ok && text.includes('"result"'), body: text.slice(0, 160) });
        } catch (error) {
          return Response.json({ customRpc: custom, ok: false, error: String(error).slice(0, 160) });
        }
      },
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";

import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Called every minute by the managed schedule; nothing else may call it.
export const Route = createFileRoute("/api/public/jobs/tick-rounds")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { tickRounds } = await import("@/lib/round-engine.server");
        try {
          const result = await tickRounds(Date.now());
          // Devnet stake payouts for finished rounds; a failure here never blocks the rounds.
          const { settlePayouts } = await import("@/lib/payout.server");
          const payouts = await settlePayouts().catch((error) => {
            console.error(error);
            return 0;
          });
          return Response.json({ ok: true, ...result, payouts });
        } catch (error) {
          console.error(error);
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});

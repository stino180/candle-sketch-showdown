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
          // Three passes 10 s apart: the schedule fires once a minute, but rounds sample every 10 s.
          // Stays well under cron-job.org's 30 s request timeout.
          const result = await tickRounds(Date.now());
          for (const delay of [10_000, 10_000]) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            const more = await tickRounds(Date.now(), { light: true });
            result.sampled += more.sampled;
            result.finalized += more.finalized;
            result.voided += more.voided;
          }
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

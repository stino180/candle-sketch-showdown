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
          const startedAt = Date.now();
          // Payouts first: they must not wait behind sampling if the run is cut short.
          const { settlePayouts } = await import("@/lib/payout.server");
          const payouts = await settlePayouts().catch((error) => {
            console.error(error);
            return 0;
          });
          // Then sampling passes 10 s apart (the schedule fires once a minute, rounds sample every
          // 10 s), stopping in time to answer well inside cron-job.org's 30 s timeout.
          const result = await tickRounds(Date.now());
          for (let pass = 1; pass < 3; pass++) {
            const next = startedAt + pass * 10_000;
            if (next - startedAt > 20_000 || Date.now() > next || next + 6_000 - startedAt > 26_000) break;
            await new Promise((resolve) => setTimeout(resolve, next - Date.now()));
            const more = await tickRounds(Date.now(), { light: true });
            result.sampled += more.sampled;
            result.finalized += more.finalized;
            result.voided += more.voided;
          }
          return Response.json({ ok: true, ...result, payouts, ms: Date.now() - startedAt });
        } catch (error) {
          console.error(error);
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});

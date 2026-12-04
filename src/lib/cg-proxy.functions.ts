// cg-proxy: the only way the app talks to CoinGecko. Runs on the server, where the key lives.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { loadChart, loadPrice } from "./cg.server";
import { loadBoardWithGate } from "./round-engine.server";

const slugInput = z.object({ slug: z.string().regex(/^[a-z0-9]{1,24}$/) });

export const getBoard = createServerFn({ method: "GET" }).handler(async () => loadBoardWithGate());

export const getChart = createServerFn({ method: "GET" })
  .inputValidator((d) => slugInput.parse(d))
  .handler(async ({ data }) => loadChart(data.slug));

export const getPrice = createServerFn({ method: "GET" })
  .inputValidator((d) => slugInput.parse(d))
  .handler(async ({ data }) => loadPrice(data.slug));

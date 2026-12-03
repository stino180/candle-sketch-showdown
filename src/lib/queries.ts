import { queryOptions } from "@tanstack/react-query";

import { getBoard, getChart, getPrice } from "./cg-proxy.functions";

export const boardQuery = queryOptions({
  queryKey: ["board"],
  queryFn: () => getBoard(),
  staleTime: 30_000,
  refetchInterval: 30_000,
});

export const chartQuery = (slug: string) =>
  queryOptions({
    queryKey: ["chart", slug],
    queryFn: () => getChart({ data: { slug } }),
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

export const priceQuery = (slug: string) =>
  queryOptions({
    queryKey: ["price", slug],
    queryFn: () => getPrice({ data: { slug } }),
    staleTime: 10_000,
    refetchInterval: 10_000,
  });

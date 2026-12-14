import { createServerFn } from "@tanstack/react-start";

/** The server's clock, so browsers with a wrong clock still time rounds correctly. */
export const getServerTime = createServerFn({ method: "GET" }).handler(async () => ({ now: Date.now() }));

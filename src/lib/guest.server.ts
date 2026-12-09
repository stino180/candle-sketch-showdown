import { getCookie, getRequest, setCookie, setResponseHeader } from "@tanstack/react-start/server";

// A server-issued, unguessable guest capability, kept out of JavaScript. No wallet or sign-in.
/** Points this browser at another player (after a wallet sign-in finds the wallet's player). */
export function setGuestId(id: string): void {
  setCookie("callit_guest", id, {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(getRequest().url).protocol === "https:",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
}

export function guestId(): string {
  setResponseHeader("Cache-Control", "no-store");
  const existing = getCookie("callit_guest");
  if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) return existing;
  const id = crypto.randomUUID();
  setCookie("callit_guest", id, {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(getRequest().url).protocol === "https:",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return id;
}

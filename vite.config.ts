// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { createRequire } from "node:module";
import type { Plugin } from "vite";

const bufferPath = createRequire(import.meta.url).resolve("buffer/");

// @solana/web3.js needs Buffer in the browser. Vite would swap "buffer" for an empty stub there,
// so in the client bundle only, resolve it to the "buffer" npm package. The server keeps node:buffer.
const browserBuffer: Plugin = {
  name: "callit-browser-buffer",
  enforce: "pre",
  applyToEnvironment: (env) => env.name === "client",
  resolveId(id) {
    return id === "buffer" || id === "node:buffer" ? bufferPath : null;
  },
};

// src/lib/solana-wallet.ts only runs after a click in the browser. Outside the client bundle,
// replace it with a stub so the server (a Cloudflare worker) never bundles @solana/web3.js.
const walletOnlyInBrowser: Plugin = {
  name: "callit-wallet-only-in-browser",
  enforce: "pre",
  applyToEnvironment: (env) => env.name !== "client",
  load(id) {
    if (!id.replace(/\\/g, "/").endsWith("/src/lib/solana-wallet.ts")) return null;
    return [
      "const browserOnly = () => { throw new Error('solana-wallet runs only in the browser'); };",
      "export const INSTALL_URL = {};",
      "export const installedWallets = () => [];",
      "export const connectWallet = browserOnly, disconnectWallet = browserOnly, devnetBalance = browserOnly,",
      "  requestDevnetSol = browserOnly, sendMemo = browserOnly;",
    ].join("\n");
  },
};

export default defineConfig({
  vite: { plugins: [browserBuffer, walletOnlyInBrowser] },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});

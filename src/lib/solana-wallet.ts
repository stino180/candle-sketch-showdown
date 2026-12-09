// Browser-only Solana helpers. Imported lazily from click handlers so server rendering never
// loads @solana/web3.js. Talks to the injected Phantom or Solflare provider directly, and sends
// through devnet itself, so it works whatever network the wallet is set to.
import { DEVNET_RPC, MEMO_PROGRAM_ID } from "./commit";

type InjectedProvider = {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toBase58(): string } | null;
  connect(opts?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: { toBase58(): string } } | void>;
  disconnect(): Promise<void>;
  signTransaction<T>(tx: T): Promise<T>;
  signMessage?(message: Uint8Array, display?: string): Promise<{ signature: Uint8Array } | Uint8Array>;
};

type WalletWindow = Window & {
  phantom?: { solana?: InjectedProvider };
  solflare?: InjectedProvider;
  solana?: InjectedProvider;
};

export type WalletName = "Phantom" | "Solflare";

function providers(): Partial<Record<WalletName, InjectedProvider>> {
  const w = window as WalletWindow;
  const phantom = w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined);
  const solflare = w.solflare?.isSolflare ? w.solflare : undefined;
  return { ...(phantom ? { Phantom: phantom } : {}), ...(solflare ? { Solflare: solflare } : {}) };
}

export function installedWallets(): WalletName[] {
  return Object.keys(providers()) as WalletName[];
}

export const INSTALL_URL: Record<WalletName, string> = {
  Phantom: "https://phantom.com/download",
  Solflare: "https://solflare.com/download",
};

let active: InjectedProvider | null = null;

export async function connectWallet(name: WalletName): Promise<string> {
  const provider = providers()[name];
  if (!provider) throw new Error(`${name} is not installed`);
  const res = await provider.connect();
  const key = (res && "publicKey" in res ? res.publicKey : provider.publicKey)?.toBase58();
  if (!key) throw new Error("The wallet did not share an address");
  active = provider;
  return key;
}

/** Asks the connected wallet to sign a plain-text message (no transaction). Returns base64. */
export async function signText(text: string): Promise<string> {
  if (!active?.signMessage) throw new Error("This wallet can't sign messages");
  const res = await active.signMessage(new TextEncoder().encode(text), "utf8");
  const bytes = res instanceof Uint8Array ? res : res.signature;
  return btoa(String.fromCharCode(...bytes));
}

export async function disconnectWallet(): Promise<void> {
  await active?.disconnect().catch(() => {});
  active = null;
}

async function connection() {
  const { Connection } = await import("@solana/web3.js");
  return new Connection(DEVNET_RPC, "confirmed");
}

/** Devnet SOL balance, in SOL. */
export async function devnetBalance(wallet: string): Promise<number> {
  const { PublicKey, LAMPORTS_PER_SOL } = await import("@solana/web3.js");
  const lamports = await (await connection()).getBalance(new PublicKey(wallet));
  return lamports / LAMPORTS_PER_SOL;
}

/** Asks the devnet faucet for 1 SOL. The public faucet is rate-limited and often refuses. */
export async function requestDevnetSol(wallet: string): Promise<void> {
  const { PublicKey, LAMPORTS_PER_SOL } = await import("@solana/web3.js");
  const conn = await connection();
  const sig = await conn.requestAirdrop(new PublicKey(wallet), LAMPORTS_PER_SOL);
  const latest = await conn.getLatestBlockhash();
  await conn.confirmTransaction({ signature: sig, ...latest }, "confirmed");
}

/** Signs and sends one devnet transaction carrying the memo; resolves with its signature once confirmed. */
/** Sends the commit memo; with `stake`, the same transaction also pays the stake to the treasury. */
export async function sendMemo(wallet: string, memo: string, stake?: { to: string; lamports: number }): Promise<string> {
  if (!active) throw new Error("Connect a wallet first");
  const [{ PublicKey, SystemProgram, Transaction, TransactionInstruction }, { Buffer }] = await Promise.all([
    import("@solana/web3.js"),
    import("buffer"),
  ]);
  const conn = await connection();
  const payer = new PublicKey(wallet);
  const latest = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: payer, ...latest }).add(
    new TransactionInstruction({
      programId: new PublicKey(MEMO_PROGRAM_ID),
      keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
      data: Buffer.from(memo, "utf8"),
    }),
  );
  if (stake) tx.add(SystemProgram.transfer({ fromPubkey: payer, toPubkey: new PublicKey(stake.to), lamports: stake.lamports }));
  const signed = await active.signTransaction(tx);
  const signature = await conn.sendRawTransaction(signed.serialize());
  await conn.confirmTransaction({ signature, ...latest }, "confirmed");
  return signature;
}

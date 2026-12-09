// A minimal legacy Solana transaction builder for system transfers, so the server can pay out
// without @solana/web3.js (which doesn't run in the Cloudflare worker). Tested against web3.js
// in src/test/solana-tx.test.ts.
import { base58Decode } from "./wallet-auth";

const SYSTEM_PROGRAM = new Uint8Array(32);

function compactU16(n: number): number[] {
  const out: number[] = [];
  let v = n;
  for (;;) {
    const byte = v & 0x7f;
    v >>= 7;
    if (v === 0) {
      out.push(byte);
      return out;
    }
    out.push(byte | 0x80);
  }
}

function u64(n: number): number[] {
  const out: number[] = [];
  let v = BigInt(n);
  for (let i = 0; i < 8; i++) {
    out.push(Number(v & 0xffn));
    v >>= 8n;
  }
  return out;
}

function key(address: string): Uint8Array {
  const bytes = base58Decode(address);
  if (bytes?.length !== 32) throw new Error(`Bad address ${address}`);
  return bytes;
}

/**
 * The message for one transaction paying each recipient from `from` (the fee payer and only
 * signer). Recipients must be distinct and not `from`.
 */
export function transferMessage(from: string, transfers: { to: string; lamports: number }[], blockhash: string): Uint8Array {
  const keys = [key(from), ...transfers.map((t) => key(t.to)), SYSTEM_PROGRAM];
  const systemIndex = keys.length - 1;
  const bytes: number[] = [1, 0, 1, ...compactU16(keys.length)];
  for (const k of keys) bytes.push(...k);
  bytes.push(...key(blockhash));
  bytes.push(...compactU16(transfers.length));
  transfers.forEach((t, i) => {
    const data = [2, 0, 0, 0, ...u64(t.lamports)];
    bytes.push(systemIndex, ...compactU16(2), 0, i + 1, ...compactU16(data.length), ...data);
  });
  return Uint8Array.from(bytes);
}

/** A signed transaction: one signature, then the message. */
export function signedTransaction(signature: Uint8Array, message: Uint8Array): Uint8Array {
  return Uint8Array.from([...compactU16(1), ...signature, ...message]);
}

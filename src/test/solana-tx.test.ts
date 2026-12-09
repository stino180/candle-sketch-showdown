// @vitest-environment node
import { Keypair, SystemInstruction, Transaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { ed25519Signer, parseSecretKey } from "@/lib/solana-sign.server";
import { signedTransaction, transferMessage } from "@/lib/solana-tx";

describe("transferMessage", () => {
  it("builds transfers web3.js reads back, with a valid signature", async () => {
    const payer = Keypair.generate();
    const a = Keypair.generate().publicKey;
    const b = Keypair.generate().publicKey;
    const blockhash = Keypair.generate().publicKey.toBase58();
    const message = transferMessage(
      payer.publicKey.toBase58(),
      [
        { to: a.toBase58(), lamports: 123_456_789 },
        { to: b.toBase58(), lamports: 5 },
      ],
      blockhash,
    );
    const sign = await ed25519Signer(parseSecretKey(JSON.stringify(Array.from(payer.secretKey)))!);
    const tx = Transaction.from(Buffer.from(signedTransaction(await sign(message), message)));
    expect(tx.verifySignatures()).toBe(true);
    expect(tx.feePayer?.toBase58()).toBe(payer.publicKey.toBase58());
    expect(tx.recentBlockhash).toBe(blockhash);
    const transfers = tx.instructions.map((i) => SystemInstruction.decodeTransfer(i));
    expect(transfers.map((t) => [t.fromPubkey.toBase58(), t.toPubkey.toBase58(), Number(t.lamports)])).toEqual([
      [payer.publicKey.toBase58(), a.toBase58(), 123_456_789],
      [payer.publicKey.toBase58(), b.toBase58(), 5],
    ]);
  });

  it("reads secret keys as a JSON array or base58, and rejects junk", () => {
    const k = Keypair.generate();
    expect(parseSecretKey(JSON.stringify(Array.from(k.secretKey)))).toEqual(Uint8Array.from(k.secretKey));
    expect(parseSecretKey("[1,2,3]")).toBeNull();
    expect(parseSecretKey("nope")).toBeNull();
  });
});

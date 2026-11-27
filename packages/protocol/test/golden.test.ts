import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { type Address, type Hex, recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";

import {
  type ActionKind,
  INTENT_DOMAIN,
  type Intent,
  encodeIntent,
  hashSecret,
  intentId,
  receiveAuthorization,
  receiveAuthorizationDigest,
  usdcDomain,
} from "../src/index.js";

/** Vectors written by contracts/evm/test/unit/GoldenVectors.t.sol; integers arrive as decimal strings. */
const goldenPath = fileURLToPath(new URL("../../../fixtures/golden/intents.json", import.meta.url));
const golden = JSON.parse(readFileSync(goldenPath, "utf8"));

const DEPOSITOR_KEY: Hex = `0x${"a11ce".padStart(64, "0")}`;

function intentFromJson(j: any): Intent {
  return {
    version: BigInt(j.version),
    route: {
      srcChainId: BigInt(j.route.srcChainId),
      srcEscrow: j.route.srcEscrow,
      dstChainId: BigInt(j.route.dstChainId),
      dstExecutor: j.route.dstExecutor,
      filler: j.route.filler,
      fillerPayout: j.route.fillerPayout,
    },
    source: {
      depositor: j.source.depositor,
      token: j.source.token,
      amountIn: BigInt(j.source.amountIn),
      refundTo: j.source.refundTo,
      maxRefundTip: BigInt(j.source.maxRefundTip),
    },
    destination: {
      token: j.destination.token,
      amountOut: BigInt(j.destination.amountOut),
      gasDrop: BigInt(j.destination.gasDrop),
      gasDropTo: j.destination.gasDropTo,
      claimantGas: BigInt(j.destination.claimantGas),
      claimant: j.destination.claimant,
      fallbackRecipient: j.destination.fallbackRecipient,
    },
    action: {
      kind: Number(j.action.kind) as ActionKind,
      recipient: j.action.recipient,
      name: j.action.name,
      adapter: j.action.adapter,
      dataHash: j.action.dataHash,
      gasLimit: BigInt(j.action.gasLimit),
    },
    timing: {
      validAfter: BigInt(j.timing.validAfter),
      lockDeadline: BigInt(j.timing.lockDeadline),
      fillDeadline: BigInt(j.timing.fillDeadline),
      dstExpiry: BigInt(j.timing.dstExpiry),
      srcExpiry: BigInt(j.timing.srcExpiry),
    },
    hashlock: j.hashlock,
    salt: j.salt,
  };
}

describe("protocol encoding matches the contracts byte for byte", () => {
  it("uses the contracts' intent domain", () => {
    expect(INTENT_DOMAIN).toBe(golden.domain);
  });

  it("hashes the secret exactly as IntentLib.hashSecret", () => {
    expect(hashSecret(golden.secret)).toBe(golden.hashlock);
  });

  it("derives Base USDC's EIP-712 domain separator", async () => {
    const { domainSeparator } = await import("viem");
    expect(domainSeparator({ domain: usdcDomain("base") })).toBe(golden.usdcDomainSeparator);
  });

  it("derives Base Sepolia USDC's domain separator (observed on-chain 2026-11-26, name \"USDC\")", async () => {
    const { domainSeparator } = await import("viem");
    expect(domainSeparator({ domain: usdcDomain("baseSepolia") })).toBe(
      "0x71f17a3b2ff373b803d70a5a07c046c1a2bc8e89c09ef722fcb047abe94c9818",
    );
  });

  for (const label of ["arrive", "pay", "action"] as const) {
    describe(label, () => {
      const vector = golden[label];
      const intent = intentFromJson(vector.intent);

      it("abi-encodes the intent identically", () => {
        expect(encodeIntent(intent)).toBe(vector.encodedIntent);
      });

      it("derives the intent id the contracts use as the 3009 nonce", () => {
        expect(intentId(intent)).toBe(vector.id);
      });

      it("builds the ReceiveWithAuthorization digest the depositor signs", () => {
        expect(receiveAuthorizationDigest(intent, usdcDomain("base"))).toBe(vector.authorizationDigest);
      });

      it("produces the same deterministic signature as Foundry", async () => {
        const account = privateKeyToAccount(DEPOSITOR_KEY);
        expect(account.address).toBe(intent.source.depositor as Address);
        const signature = await account.signTypedData(receiveAuthorization(intent, usdcDomain("base")));
        expect(signature).toBe(vector.signature);
        const recovered = await recoverTypedDataAddress({
          ...receiveAuthorization(intent, usdcDomain("base")),
          signature,
        });
        expect(recovered).toBe(intent.source.depositor);
      });
    });
  }
});

describe("guards", () => {
  it("rejects a USDC domain on the wrong chain", () => {
    const intent = intentFromJson(golden.arrive.intent);
    expect(() => receiveAuthorization(intent, { ...usdcDomain("base"), chainId: 42161 })).toThrow(/chain/);
  });

  it("rejects a malformed secret", () => {
    expect(() => hashSecret("0x1234")).toThrow(/32 bytes/);
  });
});

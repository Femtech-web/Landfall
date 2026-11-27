import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";

import { type Commitment, type Draft, type OnchainState, commitmentId, commitmentTypedData, decodeDraft, encodeDraft, hashText, phaseOf, signerOf } from "./commitment.js";

// The same vector as test_commitmentId_goldenVector in contracts/test/Sureword.t.sol.
const SUREWORD = "0x5a5A5a5a5A5a5a5a5a5A5a5A5A5a5a5A5A5A5A5A";
const c: Commitment = {
  promisor: "0x1111111111111111111111111111111111111111",
  beneficiary: "0x2222222222222222222222222222222222222222",
  beneficiaryName: "ada.qie",
  amount: 25_000_000n,
  backingBps: 5_000,
  deliverBy: 1_800_000_000n,
  rejectWindow: 2 * 86_400,
  payWindow: 5 * 86_400,
  termsHash: hashText("Logo: three concepts, two rounds of revisions."),
  salt: 42n,
};

describe("commitments", () => {
  it("hashes exactly as the contract does", () => {
    expect(commitmentId(1983, SUREWORD, c)).toBe("0x2aa1c8ff090c89283cefd4c9e8a2e9a2b92333211c175028a5245d44b04022ab");
  });

  it("recovers who signed, and no one else", async () => {
    const promisor = privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000c11e00");
    const signature = await promisor.signTypedData(commitmentTypedData(1983, SUREWORD, c));
    expect(await signerOf(1983, SUREWORD, c, signature)).toBe(promisor.address);
    expect(await signerOf(1983, SUREWORD, { ...c, amount: c.amount + 1n }, signature)).not.toBe(promisor.address);
  });

  it("carries a draft through a link, and refuses one whose terms were edited", () => {
    const draft: Draft = { v: 1, network: "testnet", sureword: SUREWORD, title: "Logo", terms: "Logo: three concepts, two rounds of revisions.", commitment: c, signatures: {} };
    expect(decodeDraft(encodeDraft(draft))).toEqual(draft);
    expect(() => decodeDraft(encodeDraft({ ...draft, terms: "Logo: one concept." }))).toThrow(/damaged/);
  });

  it("reads the running window from the clock", () => {
    const s: OnchainState = {
      status: "Delivered", late: false, deliveredAt: 1_000n, deliverBy: 5_000n, rejectWindow: 100, payWindow: 200,
      promisor: c.promisor, beneficiary: c.beneficiary, amount: 10n, paid: 0n, backing: 5n, deliverableHash: c.termsHash,
    };
    expect(phaseOf(s, 1_100n)).toEqual({ kind: "review", rejectUntil: 1_100n });
    expect(phaseOf(s, 1_101n)).toEqual({ kind: "payment", dueAt: 1_300n });
    expect(phaseOf(s, 1_301n)).toEqual({ kind: "overdue", dueAt: 1_300n });
    expect(phaseOf({ ...s, status: "Open" }, 5_001n)).toEqual({ kind: "open", lapsable: true });
  });
});

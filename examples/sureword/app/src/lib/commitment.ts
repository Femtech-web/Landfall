import { type Address, type Hex, hashTypedData, keccak256, recoverTypedDataAddress, stringToHex } from "viem";

/** Mirrors Sureword.Commitment field for field; the EIP-712 type string must match COMMITMENT_TYPEHASH. */
export interface Commitment {
  promisor: Address;
  beneficiary: Address;
  beneficiaryName: string;
  amount: bigint;
  backingBps: number;
  deliverBy: bigint;
  rejectWindow: number;
  payWindow: number;
  termsHash: Hex;
  salt: bigint;
}

export const COMMITMENT_TYPES = {
  Commitment: [
    { name: "promisor", type: "address" },
    { name: "beneficiary", type: "address" },
    { name: "beneficiaryName", type: "string" },
    { name: "amount", type: "uint256" },
    { name: "backingBps", type: "uint16" },
    { name: "deliverBy", type: "uint64" },
    { name: "rejectWindow", type: "uint32" },
    { name: "payWindow", type: "uint32" },
    { name: "termsHash", type: "bytes32" },
    { name: "salt", type: "uint256" },
  ],
} as const;

export const CANCEL_TYPES = { Cancel: [{ name: "id", type: "bytes32" }] } as const;

export const domain = (chainId: number, sureword: Address) => ({ name: "Sureword", version: "1", chainId, verifyingContract: sureword }) as const;

export const commitmentTypedData = (chainId: number, sureword: Address, c: Commitment) =>
  ({ domain: domain(chainId, sureword), types: COMMITMENT_TYPES, primaryType: "Commitment", message: c }) as const;

export const cancelTypedData = (chainId: number, sureword: Address, id: Hex) =>
  ({ domain: domain(chainId, sureword), types: CANCEL_TYPES, primaryType: "Cancel", message: { id } }) as const;

/** The commitment's id is its EIP-712 digest, which is also what both parties sign. */
export const commitmentId = (chainId: number, sureword: Address, c: Commitment): Hex => hashTypedData(commitmentTypedData(chainId, sureword, c));

/** Terms stay off-chain; the commitment carries only their hash, so either party can prove what was agreed. */
export const hashText = (text: string): Hex => keccak256(stringToHex(text));

export async function signerOf(chainId: number, sureword: Address, c: Commitment, signature: Hex): Promise<Address> {
  return recoverTypedDataAddress({ ...commitmentTypedData(chainId, sureword, c), signature });
}

/** A draft as it travels between the parties: the terms in full, and whichever signatures exist so far. */
export interface Draft {
  v: 1;
  network: "mainnet" | "testnet";
  sureword: Address;
  title: string;
  terms: string;
  commitment: Commitment;
  signatures: { promisor?: Hex; beneficiary?: Hex };
}

const toWire = (d: Draft) =>
  JSON.stringify(d, (_k, v) => (typeof v === "bigint" ? `${v}n` : v));

const fromWire = (s: string): Draft =>
  JSON.parse(s, (_k, v) => (typeof v === "string" && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v)) as Draft;

const base64url = {
  encode: (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  decode: (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))),
};

/** Drafts travel in the URL fragment, which browsers never send to a server. */
export const encodeDraft = (d: Draft) => base64url.encode(toWire(d));

export function decodeDraft(fragment: string): Draft {
  const draft = fromWire(base64url.decode(fragment));
  if (draft.v !== 1 || !draft.commitment || hashText(draft.terms) !== draft.commitment.termsHash) throw new Error("This link is damaged: its terms do not match their hash.");
  return draft;
}

export const STATUS = ["None", "Open", "Delivered", "Rejected", "Kept", "Missed", "Lapsed", "Cancelled"] as const;
export type Status = (typeof STATUS)[number];

export interface OnchainState {
  status: Status;
  late: boolean;
  deliveredAt: bigint;
  deliverBy: bigint;
  rejectWindow: number;
  payWindow: number;
  promisor: Address;
  beneficiary: Address;
  amount: bigint;
  paid: bigint;
  backing: bigint;
  deliverableHash: Hex;
}

export type Phase =
  | { kind: "open"; lapsable: boolean }
  | { kind: "review"; rejectUntil: bigint }
  | { kind: "payment"; dueAt: bigint }
  | { kind: "overdue"; dueAt: bigint }
  | { kind: "missed" }
  | { kind: "final"; status: "Kept" | "Rejected" | "Lapsed" | "Cancelled"; late: boolean };

/** What the clock makes of an on-chain state: the contract's status plus which window is running now. */
export function phaseOf(s: OnchainState, now: bigint): Phase {
  switch (s.status) {
    case "Open":
      return { kind: "open", lapsable: now > s.deliverBy };
    case "Delivered": {
      const rejectUntil = s.deliveredAt + BigInt(s.rejectWindow);
      const dueAt = rejectUntil + BigInt(s.payWindow);
      if (now <= rejectUntil) return { kind: "review", rejectUntil };
      return now <= dueAt ? { kind: "payment", dueAt } : { kind: "overdue", dueAt };
    }
    case "Missed":
      return { kind: "missed" };
    case "Kept":
    case "Rejected":
    case "Lapsed":
    case "Cancelled":
      return { kind: "final", status: s.status, late: s.late };
    default:
      throw new Error("no such commitment");
  }
}

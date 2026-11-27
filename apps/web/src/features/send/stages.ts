import type { ChainView, Decision, Session } from "@landfall/sdk";

import type { NetworkProfile } from "../../config/networks";

export type StageKey = "signed" | "locked" | "filled" | "claimed" | "settled";

export interface Stage {
  key: StageKey;
  label: string;
  chain: string;
  detail: string;
}

export const STAGES: Stage[] = [
  { key: "signed", label: "Signed", chain: "Base", detail: "You authorized this exact intent with one signature. No gas, no approval." },
  { key: "locked", label: "Locked", chain: "Base", detail: "The relayer pulled your USDC into the escrow, bound to the hashlock." },
  { key: "filled", label: "Filled", chain: "QIE", detail: "The filler put the output and your gas on QIE, and every endpoint agreed on it." },
  { key: "claimed", label: "Claimed", chain: "QIE", detail: "Your browser revealed the secret, inside its own claim and nowhere else." },
  { key: "settled", label: "Landed", chain: "QIE", detail: "Settled on QIE: delivered or executed exactly as the intent says." },
];

/** The stages with the network's own chain names. A departure is locked by the depositor, on QIE. */
export function stagesFor(network: NetworkProfile): Stage[] {
  const src = network.source.name;
  const dst = network.qie.name;
  const depart = network.direction === "depart";
  return [
    depart
      ? { key: "signed", label: "Approved", chain: src, detail: `You approved the escrow for exactly this amount of ${network.source.symbol}.` }
      : { key: "signed", label: "Signed", chain: src, detail: "You authorized this exact intent with one signature. No gas, no approval." },
    depart
      ? { key: "locked", label: "Locked", chain: src, detail: `You locked your ${network.source.symbol} in the escrow, bound to the hashlock.` }
      : { key: "locked", label: "Locked", chain: src, detail: "The relayer pulled your USDC into the escrow, bound to the hashlock." },
    { key: "filled", label: "Filled", chain: dst, detail: `The filler put the output and your gas on ${dst}, and every endpoint agreed on it.` },
    { key: "claimed", label: "Claimed", chain: dst, detail: "Your browser revealed the secret, inside its own claim and nowhere else." },
    { key: "settled", label: "Landed", chain: dst, detail: `Settled on ${dst}: delivered exactly as the intent says.` },
  ];
}

/** How far the intent has come, from the session and the chains (never from the relayer's word). */
export function reached(session: Session, view: ChainView | undefined): Set<StageKey> {
  const done = new Set<StageKey>();
  if (session.signature) done.add("signed");
  if (!view) {
    if (session.status === "revealing" || session.status === "settled") done.add("claimed");
    if (session.status === "settled") ["locked", "filled", "settled"].forEach((k) => done.add(k as StageKey));
    return done;
  }
  if (view.source !== "none") done.add("locked");
  if (view.destination !== "none") done.add("filled");
  if (session.status === "revealing" || session.status === "settled" || view.destination === "settled") done.add("claimed");
  if (view.destination === "settled") done.add("settled");
  return done;
}

export type Phase = "underway" | "landed" | "unwinding" | "refunded" | "expired" | "halted";

export function phaseOf(decision: Decision | undefined, session: Session): Phase {
  if (session.status === "settled" || (decision?.action === "done" && decision.result === "settled")) return "landed";
  if (session.status === "refunded" || (decision?.action === "done" && decision.result === "refunded")) return "refunded";
  if (session.status === "expired" || (decision?.action === "done" && decision.result === "expired")) return "expired";
  if (decision?.action === "halt") return "halted";
  if (decision?.action === "awaitRefund" || decision?.action === "refund") return "unwinding";
  return "underway";
}

export const terminal = (phase: Phase) => phase === "landed" || phase === "refunded" || phase === "expired";

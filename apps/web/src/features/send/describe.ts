import { ActionKind } from "@landfall/protocol";
import type { Session } from "@landfall/sdk";

import type { NetworkProfile } from "../../config/networks";
import { usdc } from "../../lib/format";

export interface Description {
  kind: "Arrive" | "Pay" | "Action";
  title: string;
  target: string;
}

export function describe(session: Session, network: NetworkProfile): Description {
  const a = session.intent.action;
  const amount = `${usdc(session.intent.source.amountIn)} ${network.source.symbol}`;
  if (a.kind === ActionKind.Pay) return { kind: "Pay", title: `Pay ${a.name} ${amount}`, target: a.name };
  if (a.kind === ActionKind.Action) {
    const adapter = network.adapters.find((x) => x.address.toLowerCase() === a.adapter.toLowerCase());
    return { kind: "Action", title: adapter ? `${adapter.title} · ${amount}` : `Application action · ${amount}`, target: adapter?.app ?? a.adapter };
  }
  return { kind: "Arrive", title: `Arrive on ${network.qie.name} with ${amount}`, target: a.recipient };
}

export function outcomeCopy(session: Session, network: NetworkProfile): { title: string; body: string; tone: "success" | "warn" } {
  const out = `${usdc(session.intent.destination.amountOut)} ${network.qie.token.symbol}`;
  const fallback = session.intent.destination.fallbackRecipient;
  const d = describe(session, network);
  switch (session.outcome) {
    case "actionFailed":
      return { title: "Delivered to you instead", body: `${d.target} refused the call after your reveal. As you accepted, ${out} went to your fallback address ${fallback}. Nothing is stuck.`, tone: "warn" };
    case "recipientChanged":
      return { title: "Delivered to you instead", body: `${d.target} was re-pointed after you signed, so the new address was never paid. ${out} went to your fallback address.`, tone: "warn" };
    case "nameNotResolved":
      return { title: "Delivered to you instead", body: `${d.target} stopped resolving before settlement. ${out} went to your fallback address.`, tone: "warn" };
    default:
      if (d.kind === "Pay") return { title: `${d.target} was paid`, body: `${out} reached the address ${d.target} resolved to when you signed.`, tone: "success" };
      if (d.kind === "Action") return { title: `${d.target}: done`, body: `${out} paid into ${d.target} on ${network.qie.name}, in the same transaction as your claim.`, tone: "success" };
      return {
        title: `You have landed on ${network.qie.name}`,
        body: session.intent.destination.gasDrop > 0n ? `${out} and gas for your first transactions are in ${session.intent.action.recipient}.` : `${out} is in ${session.intent.action.recipient}.`,
        tone: "success",
      };
  }
}

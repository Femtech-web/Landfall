import type { ChainView, Decision, Session } from "@landfall/sdk";
import { useEffect, useState } from "react";
import type { Hex } from "viem";

import { type NetworkProfile, PROFILES, withSource } from "../../config/networks";
import { type Logbook, type RelayerRecord, clientFor, markLog, readLog, relayerRecord, sessionStore } from "../../lib/landfall";
import { phaseOf, reached, terminal } from "./stages";

export interface IntentState {
  network: NetworkProfile | null;
  session: Session | null;
  decision?: Decision;
  view?: ChainView;
  record: RelayerRecord | null;
  log: Logbook;
  error: string | null;
  missing: boolean;
}

const POLL_MS = 2_500;

/** The network serving the session's source chain, bound to that chain; a departure's source is QIE. */
export function networkOf(session: Session): NetworkProfile | null {
  const chainId = Number(session.intent.route.srcChainId);
  const network = PROFILES.find((n) => n.sources.some((s) => s.chainId === chainId));
  return network ? withSource(network, chainId) : null;
}

/**
 * Drives an intent from this browser: every tick calls the SDK's `step`, which observes both chains and applies the
 * depositor's safety rules (it alone decides whether to reveal). Stops once the intent has ended.
 */
export function useIntent(id: Hex): IntentState {
  const [state, setState] = useState<IntentState>({ network: null, session: null, record: null, log: readLog(id), error: null, missing: false });

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let afterLanding = 0;

    const tick = async () => {
      const stored = await sessionStore.get(id);
      if (!stored) {
        setState((s) => ({ ...s, missing: true }));
        return;
      }
      const network = networkOf(stored);
      if (!network) {
        setState((s) => ({ ...s, session: stored, error: "This intent belongs to a network this app does not know." }));
        return;
      }
      try {
        const [result, record] = await Promise.all([clientFor(network).step(id), relayerRecord(network, id)]);
        let log = readLog(id);
        for (const stage of reached(result.session, result.view)) log = markLog(id, stage, stage === "signed" ? result.session.createdAt * 1000 : Date.now());
        const phase = phaseOf(result.decision, result.session);
        if (terminal(phase)) log = markLog(id, phase);
        if (stopped) return;
        setState({ network, session: result.session, decision: result.decision, ...(result.view ? { view: result.view } : {}), record, log, error: null, missing: false });
        // After landing, keep reading a little longer so the filler's redemption shows up in the logbook.
        if (!terminal(phase)) timer = setTimeout(tick, POLL_MS);
        else if (phase === "landed" && !record?.redeemTx && afterLanding++ < 24) timer = setTimeout(tick, POLL_MS * 2);
      } catch (error) {
        if (stopped) return;
        setState((s) => ({ ...s, network, session: s.session ?? stored, error: (error as Error).message }));
        timer = setTimeout(tick, POLL_MS * 2);
      }
    };

    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id]);

  return state;
}

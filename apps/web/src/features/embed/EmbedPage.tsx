import { type Session, exportRecovery } from "@landfall/sdk";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import type { Hex } from "viem";

import { LogoMark } from "../../app/Logo";
import { NETWORKS, txUrl } from "../../config/networks";
import { usdc } from "../../lib/format";
import { setNetwork } from "../../lib/network";
import { Badge } from "../../ui/Badge";
import { Callout } from "../../ui/Callout";
import { Hash } from "../../ui/Hash";
import { Spinner } from "../../ui/Spinner";
import { outcomeCopy } from "../send/describe";
import { RouteChart } from "../send/RouteChart";
import { SendFlow, draftFromParams } from "../send/SendPage";
import { STAGES, phaseOf, reached } from "../send/stages";
import { download } from "../send/IntentPage";
import { useIntent } from "../send/useIntent";
import styles from "./EmbedPage.module.css";

/** Tells the host page what happened. Informational only: hosts confirm payment on QIE themselves. */
function post(message: Record<string, unknown>) {
  if (window.parent !== window) window.parent.postMessage({ source: "landfall", ...message }, "*");
}

function useAutoHeight() {
  useEffect(() => {
    const observer = new ResizeObserver(() => post({ type: "resize", height: document.documentElement.scrollHeight }));
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);
}

function EmbedTracker({ id }: { id: Hex }) {
  const { network, session, decision, view, record } = useIntent(id);
  const phase = session ? phaseOf(decision, session) : "underway";
  useEffect(() => {
    if (session) post({ type: "status", id, phase, outcome: session.outcome });
  }, [id, phase, session]);

  if (!session || !network) {
    return (
      <p className={styles.loading}>
        <Spinner /> Reading both chains…
      </p>
    );
  }
  const done = reached(session, view);
  const active = phase === "underway" ? (STAGES.find((s) => !done.has(s.key))?.key ?? null) : null;
  const copy = phase === "landed" ? outcomeCopy(session, network) : null;
  return (
    <div className={styles.tracker}>
      <RouteChart reached={done} active={active} tone={phase === "landed" ? "landed" : phase === "unwinding" || phase === "refunded" ? "unwinding" : "underway"} from={network.source.name} to={network.qie.name} />
      {copy ? (
        <Callout tone={copy.tone} title={copy.title}>
          {copy.body}
        </Callout>
      ) : phase === "underway" ? (
        <p className={styles.loading}>
          <Spinner /> {active ? `${STAGES.find((s) => s.key === active)!.label}…` : "Working…"}
        </p>
      ) : (
        <Callout tone="warn" title={phase === "halted" ? "Stopped to protect you" : "Unwinding"}>
          {decision && "reason" in decision ? decision.reason : "Your USDC is refundable on Base."}
        </Callout>
      )}
      <div className={styles.meta}>
        <span>
          {usdc(session.intent.destination.amountOut)} {network.qie.token.symbol}
        </span>
        {record?.fillTx && <Hash value={record.fillTx} href={txUrl(network.qie.explorer, record.fillTx)} />}
        {/* Embedded storage is partitioned per host site, so the recovery file is how this intent travels elsewhere. */}
        <button type="button" className={styles.link} onClick={() => download(`landfall-${id.slice(0, 10)}.recovery.json`, exportRecovery(session))}>
          Recovery file ↓
        </button>
      </div>
    </div>
  );
}

export function EmbedPage() {
  const [params] = useSearchParams();
  const network = NETWORKS[params.get("network") === "mainnet" ? "mainnet" : "testnet"];
  const initial = useMemo(() => draftFromParams(params, network), [params, network]);
  const [session, setSession] = useState<Session | null>(null);
  useAutoHeight();
  useEffect(() => setNetwork(network.key), [network.key]);

  return (
    <div className={styles.embed}>
      <header className={styles.header}>
        <span className={styles.brand}>
          <LogoMark size={22} /> Landfall
        </span>
        <Badge tone={network.testTokens ? "brass" : "sea"}>{network.testTokens ? "Testnet sandbox" : "Mainnet"}</Badge>
      </header>
      {!network.deployed ? (
        <Callout tone="info">{network.label} is not deployed yet.</Callout>
      ) : session ? (
        <EmbedTracker id={session.id} />
      ) : (
        <SendFlow
          compact
          network={network}
          initial={initial}
          lockKind={params.has("lock")}
          onSubmitted={(s) => {
            setSession(s);
            post({ type: "submitted", id: s.id });
          }}
        />
      )}
      <footer className={styles.footer}>One signature on {network.source.name}. Secret and claim key stay in this frame's storage.</footer>
    </div>
  );
}

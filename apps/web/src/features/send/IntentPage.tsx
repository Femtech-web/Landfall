import { exportRecovery } from "@landfall/sdk";
import { motion } from "motion/react";
import { Link, useParams } from "react-router";
import type { Hex } from "viem";

import { type NetworkProfile, addressUrl, txUrl } from "../../config/networks";
import { clock, dateTime, elapsed, native, usdc } from "../../lib/format";
import { lockTxOf } from "../../lib/landfall";
import { Badge } from "../../ui/Badge";
import { ButtonLink, Button } from "../../ui/Button";
import { Callout } from "../../ui/Callout";
import { Hash } from "../../ui/Hash";
import { Panel, Row } from "../../ui/Panel";
import { Spinner } from "../../ui/Spinner";
import { describe, outcomeCopy } from "./describe";
import styles from "./IntentPage.module.css";
import { RouteChart } from "./RouteChart";
import { type Phase, type StageKey, phaseOf, reached, stagesFor } from "./stages";
import { FeeBreakdown } from "./SendPage";
import { useIntent } from "./useIntent";

const PHASE_BADGE: Record<Phase, { tone: "brass" | "sea" | "signal" | "danger" | "neutral"; label: string }> = {
  underway: { tone: "brass", label: "Under way" },
  landed: { tone: "sea", label: "Landed" },
  unwinding: { tone: "brass", label: "Unwinding" },
  refunded: { tone: "neutral", label: "Refunded" },
  expired: { tone: "neutral", label: "Expired" },
  halted: { tone: "danger", label: "Halted" },
};

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function waitingCopy(active: StageKey | null, network: NetworkProfile): string {
  const dst = network.qie.name;
  switch (active) {
    case "locked":
      return network.direction === "depart" ? `Waiting for your lock on ${network.source.name}.` : `The relayer is locking your USDC on ${network.source.name}. You pay no gas for this.`;
    case "filled":
      return `Waiting for the filler on ${dst}. Your secret stays in this browser until every ${dst} endpoint shows a matching fill.`;
    case "claimed":
      return `The fill checks out. Your browser is claiming on ${dst} with its own one-time key.`;
    case "settled":
      return `Claim sent. Waiting for ${dst} to settle it.`;
    default:
      return "Preparing.";
  }
}

export function IntentPage() {
  const id = useParams().id as Hex;
  const { network, session, decision, view, record, log, error, missing } = useIntent(id);

  if (missing) {
    return (
      <div className={`container ${styles.page}`}>
        <Callout tone="warn" title="This browser does not hold that intent">
          Sessions live in the browser that signed them. Import its recovery file on the Recover page, or look the lock up by your address.
        </Callout>
        <div style={{ marginTop: 16 }}>
          <ButtonLink to="/recover" variant="secondary">
            Go to Recover
          </ButtonLink>
        </div>
      </div>
    );
  }

  if (!session || !network) {
    return (
      <div className={`container ${styles.page} ${styles.loading}`}>
        <Spinner size={20} /> Reading both chains…
      </div>
    );
  }

  const phase = phaseOf(decision, session);
  const done = reached(session, view);
  const stages = stagesFor(network);
  const src = network.source.name;
  const lockedTx = record?.lockTx ?? lockTxOf(session.id);
  const active = phase === "underway" ? (stages.find((s) => !done.has(s.key))?.key ?? null) : null;
  const d = describe(session, network);
  const t = session.intent.timing;
  const badge = PHASE_BADGE[phase];
  const signedAt = log.signed ?? session.createdAt * 1000;
  const claimTx = session.revealAttempts.at(-1)?.txHash ?? record?.settleTx ?? null;
  const txFor: Partial<Record<StageKey, { hash: Hex; explorer: string } | null>> = {
    locked: lockedTx ? { hash: lockedTx, explorer: network.source.explorer } : null,
    filled: record?.fillTx ? { hash: record.fillTx, explorer: network.qie.explorer } : null,
    claimed: claimTx ? { hash: claimTx, explorer: network.qie.explorer } : null,
  };

  return (
    <div className={`container ${styles.page}`}>
      <div className={styles.top}>
        <Link to="/activity" className={styles.crumb}>
          ← Activity
        </Link>
        <Badge tone={network.testTokens ? "brass" : "sea"}>{network.label}</Badge>
      </div>

      <header className={styles.header}>
        <div>
          <p className="eyebrow">
            {d.kind} · <Hash value={session.id} />
          </p>
          <h1 className={styles.title}>{d.title}</h1>
        </div>
        <Badge tone={badge.tone} dot>
          {badge.label}
        </Badge>
      </header>

      <Panel className={styles.chartPanel}>
        <RouteChart reached={done} active={active} tone={phase === "landed" ? "landed" : phase === "unwinding" || phase === "refunded" ? "unwinding" : "underway"} from={src} to={network.qie.name} stages={stages} />
        <motion.div key={phase + (active ?? "")} className={styles.status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          {phase === "underway" && (
            <p>
              <Spinner size={14} /> {waitingCopy(active, network)}
            </p>
          )}
          {phase === "landed" && (() => {
            const copy = outcomeCopy(session, network);
            return (
              <Callout tone={copy.tone} title={copy.title}>
                {copy.body}
              </Callout>
            );
          })()}
          {phase === "unwinding" && decision?.action === "awaitRefund" && (
            <Callout tone="warn" title={`Unwinding: your ${network.source.symbol} comes back on ${src}`}>
              {decision.reason}. The lock becomes refundable at {dateTime(decision.refundableAt)}. Anyone can send that refund, a keeper does it for a capped tip, and you can do it yourself from Recover.
            </Callout>
          )}
          {phase === "refunded" && (
            <Callout tone="info" title={`Refunded on ${src}`}>
              Your {network.source.symbol} went back to {session.intent.source.refundTo}. The secret was never revealed.
            </Callout>
          )}
          {phase === "expired" && <Callout tone="info" title="Expired before it was locked">The authorization lapsed unused. Nothing moved.</Callout>}
          {phase === "halted" && decision?.action === "halt" && (
            <Callout tone="danger" title="Stopped to protect you">
              {decision.reason}. Your secret has not been revealed. If this persists, the lock refunds on {src} after it expires.
            </Callout>
          )}
          {error && phase === "underway" && <p className={styles.error}>Retrying: {error}</p>}
        </motion.div>
      </Panel>

      <div className={styles.columns}>
        <Panel>
          <h2 className={styles.h2}>Logbook</h2>
          <ol className={styles.log}>
            {stages.map((stage) => {
              const at = log[stage.key];
              const tx = txFor[stage.key];
              const isDone = done.has(stage.key);
              return (
                <li key={stage.key} className={`${styles.entry} ${isDone ? styles.entryDone : ""} ${active === stage.key ? styles.entryActive : ""}`}>
                  <span className={styles.entryMark} aria-hidden />
                  <div className={styles.entryBody}>
                    <div className={styles.entryHead}>
                      <strong>{stage.label}</strong>
                      <span className={styles.chain}>{stage.chain}</span>
                      {at && isDone && <span className={styles.time}>{clock(at)}{stage.key !== "signed" ? ` · +${elapsed(at - signedAt)}` : ""}</span>}
                    </div>
                    <p>{stage.detail}</p>
                    {tx && <Hash value={tx.hash} href={txUrl(tx.explorer, tx.hash)} />}
                  </div>
                </li>
              );
            })}
            {record?.redeemTx && (
              <li className={`${styles.entry} ${styles.entryDone}`}>
                <span className={styles.entryMark} aria-hidden />
                <div className={styles.entryBody}>
                  <div className={styles.entryHead}>
                    <strong>Filler repaid</strong>
                    <span className={styles.chain}>{src}</span>
                  </div>
                  <p>The filler used the now-public secret to collect your locked {network.source.symbol}.</p>
                  <Hash value={record.redeemTx} href={txUrl(network.source.explorer, record.redeemTx)} />
                </div>
              </li>
            )}
          </ol>
        </Panel>

        <div className={styles.side}>
          <Panel>
            <h2 className={styles.h2}>Manifest</h2>
            <dl>
              <Row label="You sent">
                {usdc(session.intent.source.amountIn)} {network.source.symbol} on {src}
              </Row>
              <Row label="Delivered">
                {usdc(session.intent.destination.amountOut)} {network.qie.token.symbol}
              </Row>
              <Row label="Gas included">{session.intent.destination.gasDrop > 0n ? `${native(session.intent.destination.gasDrop, network.qie.native === "ETH" ? 6 : 4)} ${network.qie.native}` : "none"}</Row>
              <Row label="Fee">
                <FeeBreakdown session={session} network={network} />
              </Row>
              <Row label={d.kind === "Arrive" ? "Recipient" : d.kind === "Pay" ? "QIE ID" : "Application"}>
                {d.kind === "Arrive" ? <Hash value={d.target} href={addressUrl(network.qie.explorer, d.target)} /> : d.target}
              </Row>
              {d.kind === "Pay" && (
                <Row label="Bound address">
                  <Hash value={session.intent.action.recipient} href={addressUrl(network.qie.explorer, session.intent.action.recipient)} />
                </Row>
              )}
              <Row label="If it cannot execute">{session.acceptFallback ? "deliver to me" : "do not reveal; refund"}</Row>
              <Row label="Claim window closes">{dateTime(Number(t.dstExpiry))}</Row>
              <Row label="Refundable from">{dateTime(Number(t.srcExpiry))}</Row>
            </dl>
          </Panel>
          <Panel tone="sunken">
            <h2 className={styles.h2}>Recovery kit</h2>
            <p className={styles.muted}>
              This file holds the secret and claim key for this intent. With it, any device can finish or unwind it, with no Landfall site or server involved.
            </p>
            <Button variant="ghost" block onClick={() => download(`landfall-${session.id.slice(0, 10)}.recovery.json`, exportRecovery(session))}>
              Download recovery file
            </Button>
          </Panel>
        </div>
      </div>
    </div>
  );
}

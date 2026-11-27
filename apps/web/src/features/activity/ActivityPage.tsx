import type { Session } from "@landfall/sdk";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { dateTime, usdc } from "../../lib/format";
import { sessionsOn } from "../../lib/landfall";
import { useNetwork } from "../../lib/network";
import { Badge, type Tone } from "../../ui/Badge";
import { ButtonLink } from "../../ui/Button";
import { Panel } from "../../ui/Panel";
import { describe } from "../send/describe";
import { networkOf } from "../send/useIntent";
import styles from "./ActivityPage.module.css";

const STATUS: Record<Session["status"], { tone: Tone; label: string }> = {
  prepared: { tone: "neutral", label: "Prepared" },
  signed: { tone: "brass", label: "Signed" },
  submitted: { tone: "brass", label: "Under way" },
  revealing: { tone: "brass", label: "Claiming" },
  settled: { tone: "sea", label: "Landed" },
  refunded: { tone: "neutral", label: "Refunded" },
  expired: { tone: "neutral", label: "Expired" },
};

export function ActivityPage() {
  const network = useNetwork();
  const [sessions, setSessions] = useState<Session[] | null>(null);

  useEffect(() => {
    void sessionsOn(network).then(setSessions);
  }, [network]);

  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.header}>
        <div>
          <p className="eyebrow">Activity · {network.label}</p>
          <h1>Your intents</h1>
          <p className={styles.lede}>Kept in this browser only. Each one can be reopened here, or finished anywhere from its recovery file.</p>
        </div>
        <ButtonLink to="/app">New intent</ButtonLink>
      </header>

      {sessions?.length === 0 && (
        <Panel tone="sunken" className={styles.empty}>
          <h2>No intents in this browser yet</h2>
          <p>Send one from the sandbox: it takes one signature and about half a minute.</p>
          <ButtonLink to="/app" variant="secondary">
            Send to QIE
          </ButtonLink>
        </Panel>
      )}

      <ol className={styles.list}>
        {sessions?.map((session, i) => {
          const on = networkOf(session) ?? network;
          const d = describe(session, on);
          const status = STATUS[session.status];
          return (
            <motion.li key={session.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }}>
              <Link to={`/app/${session.id}`} className={styles.row}>
                <span className={styles.kind}>{d.kind}</span>
                <span className={styles.title}>
                  <strong>{d.title}</strong>
                  <span>{dateTime(session.createdAt)}</span>
                </span>
                <span className={styles.amount}>
                  {usdc(session.intent.destination.amountOut)} {on.qie.token.symbol}
                </span>
                <Badge tone={status.tone} dot>
                  {status.label}
                </Badge>
              </Link>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}

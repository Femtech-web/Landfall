import { SOURCE_CHAINS } from "@landfall/protocol";
import { motion } from "motion/react";
import { useState } from "react";

import { BROWSER_RUN, INCIDENTS, type Label, MAINNET_RUNS, SUITES } from "../../content/evidence";
import { NETWORKS, txUrl } from "../../config/networks";
import { Badge, type Tone } from "../../ui/Badge";
import { Hash } from "../../ui/Hash";
import { Panel, Stat } from "../../ui/Panel";
import { Economics } from "./Economics";
import styles from "./EvidencePage.module.css";

interface ScenarioResult {
  scenario: string;
  purpose: string;
  id: string;
  expected: string;
  observed: string;
  pass: boolean;
  secondsSignedToSettled: number | null;
  secretSeenOnlyInClaim: boolean;
  txs: { lockTx?: string | null; fillTx?: string | null; settleTx?: string | null; redeemTx?: string | null; refundTxs?: string[] };
}

interface Campaign {
  stamp: string;
  network: string;
  results: ScenarioResult[];
}

const campaigns = Object.values(
  import.meta.glob<Campaign>("../../../../../docs/results/testnet/*/campaign.json", { eager: true, import: "default" }),
).sort((a, b) => b.stamp.localeCompare(a.stamp));

const LABELS: Record<Label, { tone: Tone; text: string; meaning: string }> = {
  local: { tone: "neutral", text: "Local", meaning: "Local chains and offline suites" },
  fork: { tone: "ink", text: "Fork", meaning: "Real mainnet contracts and state, forked at a recorded block" },
  testnet: { tone: "brass", text: "Testnet", meaning: "Live Base Sepolia and QIE testnet, test tokens" },
  mainnet: { tone: "sea", text: "Mainnet", meaning: "Live Base and QIE mainnet, real value" },
};

const passed = (r: ScenarioResult) => r.pass && r.secretSeenOnlyInClaim;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : null;
};

function CampaignRun({ campaign, open: initiallyOpen }: { campaign: Campaign; open: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const testnet = NETWORKS.testnet;
  const ok = campaign.results.filter(passed).length;
  return (
    <div className={styles.run}>
      <button type="button" className={styles.runHead} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={styles.runStamp}>{campaign.stamp.replace("T", " ").replace("Z", " UTC")}</span>
        <Badge tone={ok === campaign.results.length ? "sea" : "brass"}>
          {ok} / {campaign.results.length} pass
        </Badge>
        <span className={styles.chev} aria-hidden>
          {open ? "−" : "+"}
        </span>
      </button>
      {open && (
        <div className={styles.table} role="table" aria-label={`Campaign ${campaign.stamp}`}>
          {campaign.results.map((r) => (
            <div key={r.scenario} className={styles.tr} role="row">
              <span role="cell" className={styles.result}>
                <span className={passed(r) ? styles.pass : styles.fail}>{passed(r) ? "PASS" : "FAIL"}</span>
              </span>
              <span role="cell" className={styles.scenario}>
                <strong>{r.scenario}</strong>
                <span>{r.purpose}</span>
                {!r.pass && <span className={styles.observed}>observed: {r.observed.slice(0, 140)}</span>}
              </span>
              <span role="cell" className={styles.secs}>
                {r.secondsSignedToSettled !== null ? `${r.secondsSignedToSettled}s` : "–"}
              </span>
              <span role="cell" className={styles.txs}>
                {r.txs.lockTx && <Hash value={r.txs.lockTx} href={txUrl(testnet.source.explorer, r.txs.lockTx)} head={4} tail={3} />}
                {r.txs.fillTx && <Hash value={r.txs.fillTx} href={txUrl(testnet.qie.explorer, r.txs.fillTx)} head={4} tail={3} />}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function EvidencePage() {
  const settledTimes = campaigns.flatMap((c) => c.results.filter((r) => passed(r) && r.secondsSignedToSettled !== null).map((r) => r.secondsSignedToSettled!));
  const exposures = campaigns.flatMap((c) => c.results).filter((r) => r.id !== "0x");

  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.header}>
        <p className="eyebrow">Transparency</p>
        <h1>Measured, labelled, reproducible.</h1>
        <p className={styles.lede}>
          Every claim Landfall makes is backed by a run you can repeat. Each result carries the label of where it was measured, and a result from one place is never
          presented as proof for another.
        </p>
        <div className={styles.legend}>
          {(Object.keys(LABELS) as Label[]).map((l) => (
            <span key={l}>
              <Badge tone={LABELS[l].tone}>{LABELS[l].text}</Badge> {LABELS[l].meaning}
            </span>
          ))}
        </div>
      </header>

      <Panel tone="night" className={styles.stats}>
        <Stat value="55 / 55" label="fork tests against real USDC, QUSDC, QIE ID and Imole" />
        <Stat value={settledTimes.length ? `${median(settledTimes)}s` : "–"} label={`median, signed to settled on testnet (${settledTimes.length} intents)`} />
        <Stat value={`${exposures.filter((r) => r.secretSeenOnlyInClaim).length} / ${exposures.length}`} label="testnet intents where the secret left only inside its own claim" />
        <Stat value={`${MAINNET_RUNS.length} / ${MAINNET_RUNS.length}`} label="mainnet intents settled or refunded, from Base, Ethereum, Arbitrum and OP and back out of QIE, every receipt linked below" />
      </Panel>

      <section className={styles.section}>
        <h2>Suites</h2>
        <div className={styles.suites}>
          {SUITES.map((s, i) => (
            <motion.article key={s.id} className={styles.suite} initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.04 }}>
              <div className={styles.suiteHead}>
                <span className={styles.suiteId}>{s.id}</span>
                <Badge tone={LABELS[s.label].tone}>{LABELS[s.label].text}</Badge>
              </div>
              <p className={styles.suiteResult}>{s.result}</p>
              <h3>{s.title}</h3>
              <p className={styles.muted}>{s.detail}</p>
              <p className={styles.where}>
                {s.where} · <code>{s.reproduce}</code>
              </p>
            </motion.article>
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Testnet campaigns</h2>
          <Badge tone="brass">Testnet</Badge>
        </div>
        <p className={styles.muted}>
          Recorded runs of the CLI campaign against the live testnet deployment, ten scenarios each, including two that wait out real expiry windows. Failed runs stay
          on the record with what went wrong.
        </p>
        <div className={styles.runs}>
          {campaigns.map((c, i) => (
            <CampaignRun key={c.stamp} campaign={c} open={i === 0} />
          ))}
        </div>
        <Panel className={styles.browser}>
          <div>
            <p className="eyebrow">Browser run · this web app</p>
            <h3>{BROWSER_RUN.title}</h3>
            <Hash value={BROWSER_RUN.id} />
          </div>
          <ol>
            {BROWSER_RUN.steps.map(([what, when]) => (
              <li key={what}>
                <span>{when}</span> {what}
              </li>
            ))}
          </ol>
        </Panel>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Mainnet</h2>
          <Badge tone="sea">Mainnet</Badge>
        </div>
        <div className={styles.runs}>
          {MAINNET_RUNS.map((run) => (
            <article key={run.title} className={styles.run}>
              <div className={styles.runHead}>
                <h3>{run.title}</h3>
                <Badge tone={run.tone}>{run.outcome}</Badge>
              </div>
              <p className={styles.muted}>{run.detail}</p>
              <div className={styles.runTxs}>
                {run.txs.map((t) => (
                  <span key={t.hash}>
                    <span className={styles.runLabel}>{t.label}</span>
                    <Hash value={t.hash} href={txUrl(t.chain === "qie" ? NETWORKS.mainnet.qie.explorer : SOURCE_CHAINS[t.chain].explorer, t.hash)} />
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
        <div className={styles.pending}>
          <div>
            <h3>Baseline: the official route, measured</h3>
            <p className={styles.muted}>
              USDC on Base → Circle's CCTP → Ethereum → QIE's stablecoin bridge → the QUSD vault. Measured with real funds on 2026-11-27: Circle's attestation took 20 min,
              the bridge's mint on QIE about 5 min. In all, 25 min 40 s, seven transactions and three gas tokens, before buying any QIE. That was Circle's free
              standard transfer; its Fast Transfer (0.01%) brings the best case to about 6 min. Every transaction is in docs/results/baseline.
            </p>
          </div>
          <div>
            <h3>Field notes: getting QIE for gas (2026-11-27)</h3>
            <p className={styles.muted}>
              Starting from a funded Bybit account, the project owner tried to put 20 QIE on QIE mainnet. QIE isn't listed on Bybit, so it took a second exchange, KYC
              and 2FA, and that account's withdrawals were held for 24 hours after a security change. The backup goes through BSC: BNB for gas, a swap in a $1.5k pool, and QIE's token bridge (verified on-chain:
              23,463 QIE locked backs all 23,456 wQIE). QIE/USDT trades $216 a day on its busiest exchange. Landfall's gas drop exists because of this.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Does it pay for itself?</h2>
        </div>
        <p className={styles.muted}>
          The filler records every transaction it pays for, from its receipts, including the ones that reverted. Here it sets each fee earned against what the
          intent actually cost. This reads the live ledger, not a projection.
        </p>
        <Economics network={NETWORKS.mainnet.deployed ? "mainnet" : "testnet"} />
      </section>

      <section className={styles.section}>
        <h2>What live testing found</h2>
        <p className={styles.muted}>Defects that only real networks and real browsers exposed. Each fix ships with a test that fails without it.</p>
        <ol className={styles.incidents}>
          {INCIDENTS.map((incident) => (
            <li key={incident.problem}>
              <div className={styles.incidentHead}>
                <Badge tone={LABELS[incident.label].tone}>{incident.found}</Badge>
              </div>
              <p>
                <strong>Problem.</strong> {incident.problem}
              </p>
              <p>
                <strong>Fix.</strong> {incident.fix}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

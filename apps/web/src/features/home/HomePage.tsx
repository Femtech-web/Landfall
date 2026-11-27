import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { BROWSER_RUN } from "../../content/evidence";
import { ButtonLink } from "../../ui/Button";
import { CodeTabs, type Tab } from "../docs/CodeTabs";
import { RouteChart } from "../send/RouteChart";
import { STAGES, type StageKey } from "../send/stages";
import styles from "./HomePage.module.css";

/** Replays the recorded browser run's real timings, compressed. */
const REPLAY: { stage: StageKey; at: number; label: string }[] = [
  { stage: "signed", at: 0, label: "0 s" },
  { stage: "locked", at: 1400, label: "+19 s" },
  { stage: "filled", at: 2700, label: "+26 s" },
  { stage: "claimed", at: 3500, label: "+26 s" },
  { stage: "settled", at: 4300, label: "+29 s" },
];

function useReplay() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(reduce ? REPLAY.length - 1 : 0);
  useEffect(() => {
    if (reduce) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const run = () => {
      setStep(0);
      REPLAY.forEach((r, i) => timers.push(setTimeout(() => setStep(i), r.at)));
      timers.push(setTimeout(run, 8200));
    };
    run();
    return () => timers.forEach(clearTimeout);
  }, [reduce]);
  return step;
}

const rise = (delay: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, delay, ease: [0.16, 1, 0.3, 1] as const } });

function Hero() {
  const step = useReplay();
  const reached = new Set(REPLAY.slice(0, step + 1).map((r) => r.stage));
  const landed = step === REPLAY.length - 1;
  return (
    <section className={styles.hero}>
      <div className={`container ${styles.heroGrid}`}>
        <div className={styles.heroCopy}>
          <motion.p className={styles.kicker} {...rise(0)}>
            <span className={styles.live} /> Live on QIE mainnet · Stage 1 · Base → QIE
          </motion.p>
          <motion.h1 {...rise(0.06)}>
            Your USDC is on Base.
            <br />
            <span>It lands done on QIE.</span>
          </motion.h1>
          <motion.p className={styles.lede} {...rise(0.14)}>
            One signature turns USDC on Base into a finished action on QIE: arrive with QUSDC and gas, pay a QIE ID, or pay inside a QIE app. No bridge tabs. No gas token
            to find first. Nothing that can get stuck.
          </motion.p>
          <motion.div className={styles.ctas} {...rise(0.22)}>
            <ButtonLink to="/app" size="lg">
              Open the app
            </ButtonLink>
            <ButtonLink to="/judges" size="lg" variant="ghost">
              Judge walkthrough
            </ButtonLink>
          </motion.div>
        </div>

        <motion.div className={styles.chartCard} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.8, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}>
          <div className={styles.chartHead}>
            <span className="eyebrow">Recorded run · {BROWSER_RUN.title.replace(" from this web app", "")}</span>
            <span className={landed ? styles.landed : styles.underway}>{landed ? "Landed" : "Under way"}</span>
          </div>
          <RouteChart reached={reached} active={landed ? null : (REPLAY[step + 1]?.stage ?? null)} tone={landed ? "landed" : "underway"} />
          <ol className={styles.ticker}>
            {REPLAY.map((r, i) => (
              <li key={r.stage} className={i <= step ? styles.tickOn : ""}>
                <span>{r.label}</span>
                {STAGES.find((s) => s.key === r.stage)!.label}
              </li>
            ))}
          </ol>
        </motion.div>
      </div>
    </section>
  );
}

const CAPABILITIES = [
  {
    kind: "arrive",
    title: "Arrive",
    line: "QUSDC plus QIE gas, at your address.",
    body: "Your first minute on QIE starts with a balance and gas to use it. No exchange, no faucet, no second network to fund.",
  },
  {
    kind: "pay",
    title: "Pay",
    line: "Pay anyone by their QIE ID.",
    body: "The name is resolved on every endpoint before you sign and again at settlement. If it is re-pointed in between, the new address is never paid.",
  },
  {
    kind: "action",
    title: "Actions",
    line: "Finish the thing you came to do.",
    body: "Pay an Imole solar installment straight from Base. If the app refuses, you choose: delivery to you, or a refund. Never stuck in between.",
  },
];

const TODAY = [
  "Burn USDC on Base through Circle's CCTP, then wait for the attestation (20 min measured)",
  "Mint the USDC on Ethereum, approve it, and lock it on QIE's stablecoin bridge (Ethereum gas)",
  "Wait for the bridge to mint on QIE (about 5 min measured)",
  "Buy QIE for gas somewhere that lists it, and get it to QIE",
  "Approve, then deposit into the vault for QUSDC",
  "Finally, pay",
];

const OPENS = [
  {
    tag: "Commerce",
    title: "Sureword",
    body: "Backed commercial promises on QIE. A client funds a reserve from Base through the widget; missed payments settle from it automatically, on a record nobody can edit.",
    note: "Reference application on the public widget · live on QIE mainnet, capped at 20 QUSDC · not part of Landfall's submission",
  },
  {
    tag: "Energy",
    title: "Imole",
    body: "Pay-as-you-go solar kits on QIE. One signature on Base paid Imole's public demo kit and turned it on, in 25.5 s on mainnet.",
    note: "Independent project, reached through ImoleAdapter · not a partnership",
  },
];

const SNIPPETS: Tab[] = [
  { label: "HTML", lang: "html", code: '<script src="https://landfall-nu.vercel.app/widget/v1.js" defer></script>\n\n<landfall-pay network="mainnet" kind="pay" name="shop.qie" amount="25" lock></landfall-pay>' },
  { label: "React", lang: "tsx", code: 'import { LandfallPay } from "@uselandfall/widget/react";\n\n<LandfallPay network="mainnet" kind="pay" name="shop.qie" amount="25" lock\n  onStatus={(s) => s.phase === "landed" && checkOrderOnQie(s.id)} />' },
  { label: "Vue", lang: "vue", code: '<script setup lang="ts">\nimport { LandfallPay } from "@uselandfall/widget/vue";\n</script>\n\n<template>\n  <LandfallPay network="mainnet" kind="pay" name="shop.qie"\n    amount="25" lock @status="onStatus" />\n</template>' },
  { label: "Angular", lang: "html", code: '<!-- with LandfallPayComponent imported -->\n<landfall-widget network="mainnet" kind="pay" name="shop.qie" amount="25"\n  [lock]="true" (status)="onStatus($event)" />' },
];

export function HomePage() {
  return (
    <>
      <Hero />

      <section className={`container ${styles.section}`}>
        <div className={styles.statement}>
          <p className="eyebrow">Why Landfall</p>
          <h2>
            QIE is building the infrastructure of digital trust. Landfall makes it reachable from beyond its own network, starting with the USDC people already hold on
            Base.
          </h2>
        </div>
        <div className={styles.capabilities}>
          {CAPABILITIES.map((c, i) => (
            <motion.article key={c.kind} className={styles.capability} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ delay: i * 0.08, duration: 0.5 }}>
              <span className={styles.capIndex}>0{i + 1}</span>
              <h3>{c.title}</h3>
              <p className={styles.capLine}>{c.line}</p>
              <p className={styles.capBody}>{c.body}</p>
              <Link to={`/app?kind=${c.kind}`} className={styles.capLink}>
                Try {c.title.toLowerCase()} →
              </Link>
            </motion.article>
          ))}
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <div className={styles.compare}>
          <div className={styles.today}>
            <p className="eyebrow">Today, by the official route</p>
            <ol>
              {TODAY.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
            <p className={styles.footnote}>
              Measured on mainnet on 2026-11-27: three chains, three gas tokens, seven transactions, and 25 min 40 s for the bridge path alone, before buying any QIE.
            </p>
          </div>
          <div className={styles.withLandfall}>
            <p className="eyebrow">With Landfall</p>
            <p className={styles.big}>1</p>
            <p className={styles.bigLabel}>signature on Base. No ETH, no QIE, no approval.</p>
            <p className={styles.measured}>
              Measured on mainnet: signed to settled in <strong>25.7 s</strong>, from a wallet holding no ETH and no QIE. On testnet, from this web app: {BROWSER_RUN.seconds} s.
            </p>
            <ButtonLink to="/evidence" variant="secondary">
              See the evidence
            </ButtonLink>
          </div>
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <div className={styles.statement}>
          <p className="eyebrow">What it opens</p>
          <h2>QIE's trust, used by people whose money lives elsewhere.</h2>
        </div>
        <div className={styles.opens}>
          {OPENS.map((o) => (
            <article key={o.title} className={styles.capability}>
              <span className={styles.capIndex}>{o.tag}</span>
              <h3>{o.title}</h3>
              <p className={styles.capBody}>{o.body}</p>
              <p className={styles.openNote}>{o.note}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <div className={styles.trust}>
          <div>
            <p className="eyebrow">Trust, stated plainly</p>
            <h2>What you do not have to trust, and what you still do.</h2>
            <p className={styles.muted}>
              Landfall is a hashlocked exchange between you and a filler. It is not trustless, and it does not pretend to be. Every assumption is written down and tested,
              including the ones that would cost you if they failed.
            </p>
            <Link to="/docs/security" className={styles.capLink}>
              Read the security model →
            </Link>
          </div>
          <div className={styles.trustCols}>
            <div>
              <h3>Not trusted</h3>
              <ul>
                <li>The filler: it is repaid only with a secret your browser reveals after the delivery is on QIE.</li>
                <li>The relayer: it can only submit exactly what you signed.</li>
                <li>Any single RPC: the secret is revealed only when every endpoint agrees on the fill.</li>
                <li>This website: any device with your recovery file, or just your address, can finish or refund.</li>
                <li>An owner: the contracts have none, and no upgrade path.</li>
              </ul>
            </div>
            <div>
              <h3>Still trusted</h3>
              <ul>
                <li>QIE includes your claim before its window closes; your browser retries, and a keeper resubmits leaked claims.</li>
                <li>USDC's issuer on Base, and QUSDC's bridge keys on QIE (two externally owned accounts, disclosed in full).</li>
                <li>Your browser keeps the session until settlement, or you keep the recovery file.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <div className={styles.build}>
          <div>
            <p className="eyebrow">For QIE apps</p>
            <h2>Accept USDC from Base in the stack you already use.</h2>
            <p className={styles.muted}>
              The widget is one element in plain HTML and a component in React, Next.js, Vue and Angular. It handles the wallet, the signature, the tracking and the
              recovery file. Arrive and Pay need nothing on chain. Only an app that wants a call into its own contract adds an adapter: a small stateless contract.
            </p>
            <div className={styles.ctas}>
              <ButtonLink to="/docs/widget" variant="secondary">
                Widget guide
              </ButtonLink>
              <ButtonLink to="/docs/integrations" variant="ghost">
                Integrations
              </ButtonLink>
              <ButtonLink to="/docs/sdk" variant="ghost">
                SDK reference
              </ButtonLink>
            </div>
          </div>
          <div className={styles.code}>
            <CodeTabs tabs={SNIPPETS} />
          </div>
        </div>
      </section>
    </>
  );
}

import { animate, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";

import { useNetwork } from "../../lib/network";
import { ButtonLink } from "../../ui/Button";
import { ChainIcon } from "../../ui/ChainIcon";
import { CodeTabs, type Tab } from "../docs/CodeTabs";
import { SendFlow, draftFromParams } from "../send/SendPage";
import styles from "./HomePage.module.css";

const reveal = (delay = 0) => ({
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-80px" },
  transition: { duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] as const },
});

const rise = (delay: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] as const } });

/** Counts up to a measured number once it scrolls into view. */
function Counter({ to, decimals = 0, suffix = "" }: { to: number; decimals?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const [value, setValue] = useState(reduce ? to : 0);
  useEffect(() => {
    if (!inView || reduce) return;
    const controls = animate(0, to, { duration: 1.4, ease: [0.16, 1, 0.3, 1], onUpdate: setValue });
    return () => controls.stop();
  }, [inView, reduce, to]);
  return (
    <span ref={ref}>
      {value.toFixed(decimals)}
      {suffix}
    </span>
  );
}

function Hero() {
  const network = useNetwork();
  const navigate = useNavigate();
  const initial = useMemo(() => draftFromParams(new URLSearchParams(), network), [network]);
  return (
    <section className={styles.hero}>
      <div className={styles.orbs} aria-hidden>
        <span />
        <span />
        <span />
      </div>
      <div className={`container ${styles.heroGrid}`}>
        <div className={styles.heroCopy}>
          <motion.div {...rise(0)}>
            <Link to="/transparency" className={styles.pill}>
              <span className={styles.live} />
              Live on QIE mainnet <span className={styles.pillSep}>·</span> settled in 25.7 s <span aria-hidden>→</span>
            </Link>
          </motion.div>
          <motion.h1 {...rise(0.06)}>
            USDC anywhere.
            <br />
            <span className="gradient-text">Done on QIE.</span>
          </motion.h1>
          <motion.p className={styles.lede} {...rise(0.14)}>
            One signature turns the USDC people already hold into a finished action on QIE: arrive with QUSDC and gas, pay a QIE ID, or pay inside a QIE
            app. No bridge, no gas token to buy first, and a refund anyone can trigger if anything stalls.
          </motion.p>
          <motion.div className={styles.ctas} {...rise(0.22)}>
            <ButtonLink to="/app" size="lg">
              Launch app
            </ButtonLink>
            <ButtonLink to="/docs/widget" size="lg" variant="ghost">
              Add it to your app
            </ButtonLink>
          </motion.div>
          <motion.div className={styles.route} {...rise(0.3)}>
            <span className={styles.routeLabel}>From</span>
            <div className={styles.routeChains}>
              {network.sources.filter((s) => s.live).map((s) => (
                <span key={s.key} className={styles.routeChain} title={`${s.name}: live`}>
                  <ChainIcon chain={s.key} size={26} />
                </span>
              ))}
            </div>
            <span className={styles.routeArrow} aria-hidden />
            <span className={styles.routeChain} title="QIE">
              <ChainIcon chain="qie" size={30} />
            </span>
          </motion.div>
        </div>

        <motion.div className={`glass ${styles.heroCard}`} initial={{ opacity: 0, y: 30, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.9, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}>
          <div className={styles.cardHead}>
            <span>Send to QIE</span>
            <span className={styles.cardNet}>{network.testTokens ? "Sandbox" : "Mainnet"}</span>
          </div>
          {network.deployed ? (
            <SendFlow key={network.key} network={network} initial={initial} onSubmitted={(s) => navigate(`/app/${s.id}`)} compact />
          ) : (
            <p className={styles.muted}>Switch to the sandbox to try it end to end.</p>
          )}
        </motion.div>
      </div>
    </section>
  );
}

const STATS = [
  { value: <Counter to={25.7} decimals={1} suffix=" s" />, label: "Signed to settled, on mainnet" },
  { value: <Counter to={1} />, label: "Signature. No ETH, no QIE, no approval" },
  { value: <>7 → 1</>, label: "Transactions, against QIE's official route" },
  { value: <Counter to={100} suffix="%" />, label: "Of mainnet intents settled or refunded, on record" },
];

const STEPS = [
  { n: "01", title: "Sign once", body: "A USDC authorization on the chain the money is on. Not an approval, and no gas." },
  { n: "02", title: "Escrowed", body: "The relayer locks it under a hash time-lock in an escrow with no owner, and pays the gas." },
  { n: "03", title: "Filled on QIE", body: "A filler delivers QUSDC, and QIE for gas, before your browser reveals anything." },
  { n: "04", title: "Settled", body: "Your browser claims once every QIE endpoint agrees. Executed, or delivered to you. Otherwise it refunds." },
];

const MODES = [
  { kind: "arrive", title: "Arrive", line: "QUSDC plus QIE gas, at your address.", body: "Your first minute on QIE starts with a balance and the gas to use it. No exchange, no faucet, no second network to fund." },
  { kind: "pay", title: "Pay", line: "Pay anyone by their QIE ID.", body: "Resolved on every endpoint before you sign, and again at settlement. If it is re-pointed in between, the new address is never paid." },
  { kind: "action", title: "Actions", line: "Finish the thing you came to do.", body: "Pay an Imole solar installment straight from Base. If the app refuses, you choose: delivery to you, or a refund. Never stuck in between." },
];

const TODAY = [
  "Burn USDC on Base through Circle's CCTP, then wait for the attestation (seconds with Fast Transfer, 20 min on standard)",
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
    href: "https://sureword-neon.vercel.app",
    cta: "Open Sureword",
  },
  {
    tag: "Energy",
    title: "Imole",
    body: "Pay-as-you-go solar kits on QIE. One signature on Base paid Imole's public demo kit and turned it on, in 25.5 s on mainnet.",
    note: "Independent project, reached through ImoleAdapter · not a partnership",
    href: "https://github.com/Onegeex/IMOLE",
    cta: "Imole on GitHub",
  },
];

const SNIPPETS: Tab[] = [
  { label: "HTML", lang: "html", code: '<script src="https://landfall-nu.vercel.app/widget/v1.js" defer></script>\n\n<landfall-pay network="mainnet" kind="pay" name="shop.qie" amount="25" lock></landfall-pay>' },
  { label: "React", lang: "tsx", code: 'import { LandfallPay } from "@uselandfall/widget/react";\n\n<LandfallPay network="mainnet" kind="pay" name="shop.qie" amount="25" lock\n  onStatus={(s) => s.phase === "landed" && checkOrderOnQie(s.id)} />' },
  { label: "Vue", lang: "vue", code: '<script setup lang="ts">\nimport { LandfallPay } from "@uselandfall/widget/vue";\n</script>\n\n<template>\n  <LandfallPay network="mainnet" kind="pay" name="shop.qie"\n    amount="25" lock @status="onStatus" />\n</template>' },
  { label: "Angular", lang: "html", code: '<!-- with LandfallPayComponent imported -->\n<landfall-widget network="mainnet" kind="pay" name="shop.qie" amount="25"\n  [lock]="true" (status)="onStatus($event)" />' },
];

function ModeIcon({ kind }: { kind: string }) {
  const path =
    kind === "arrive" ? "M12 3v12m0 0l-5-5m5 5l5-5M5 20h14" : kind === "pay" ? "M4 12h12m0 0l-4-4m4 4l-4 4M20 5v14" : "M12 3l2.6 5.6L20 9.5l-4 4.1.9 5.9-4.9-2.8-4.9 2.8.9-5.9-4-4.1 5.4-.9z";
  return (
    <span className={styles.modeIcon} aria-hidden>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}

export function HomePage() {
  return (
    <>
      <Hero />

      <section className="container">
        <motion.div className={styles.stats} {...reveal()}>
          {STATS.map((s) => (
            <div key={s.label} className={styles.stat}>
              <strong className="gradient-text">{s.value}</strong>
              <span>{s.label}</span>
            </div>
          ))}
        </motion.div>
      </section>

      <section className={`container ${styles.section}`}>
        <motion.div className="section-head" {...reveal()}>
          <p className="eyebrow">How it works</p>
          <h2>One signature on one chain. A finished action on another.</h2>
          <p>A hashlocked exchange between you and a filler. Your browser holds the secret, and reveals it only once the delivery is on QIE.</p>
        </motion.div>
        <div className={styles.steps}>
          <motion.span className={styles.stepLine} aria-hidden initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 1.4, ease: [0.65, 0, 0.35, 1] }} />
          {STEPS.map((s, i) => (
            <motion.div key={s.n} className={styles.step} {...reveal(0.15 + i * 0.12)}>
              <span className={styles.stepDot}>{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <motion.div className="section-head" {...reveal()}>
          <p className="eyebrow">Three ways to land</p>
          <h2>QIE is building the infrastructure of digital trust. Landfall makes it reachable from wherever the money already is.</h2>
        </motion.div>
        <div className={styles.modes}>
          {MODES.map((m, i) => (
            <motion.article key={m.kind} className={styles.mode} {...reveal(i * 0.08)}>
              <ModeIcon kind={m.kind} />
              <h3>{m.title}</h3>
              <p className={styles.modeLine}>{m.line}</p>
              <p className={styles.modeBody}>{m.body}</p>
              <Link to={`/app?kind=${m.kind}`} className={styles.textLink}>
                Try {m.title.toLowerCase()} →
              </Link>
            </motion.article>
          ))}
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <motion.div className={styles.compare} {...reveal()}>
          <div className={styles.today}>
            <p className="eyebrow">Today, by the official route</p>
            <ol>
              {TODAY.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
            <p className={styles.footnote}>
              Measured on mainnet on 2026-11-27: three chains, three gas tokens, seven transactions. About 6 min at best with Circle's Fast Transfer; our run took
              25 min 40 s on the free standard transfer. Before any of it, QIE for gas.
            </p>
          </div>
          <div className={styles.withLandfall}>
            <p className="eyebrow">With Landfall</p>
            <p className={`${styles.big} gradient-text`}>1</p>
            <p className={styles.bigLabel}>signature. No ETH, no QIE, no approval.</p>
            <p className={styles.measured}>
              Measured on mainnet: signed to settled in <strong>25.7 s</strong>, from a wallet holding no ETH and no QIE.
            </p>
            <ButtonLink to="/transparency" variant="secondary">
              See every receipt
            </ButtonLink>
          </div>
        </motion.div>
      </section>

      <section className={`container ${styles.section}`}>
        <motion.div className="section-head" {...reveal()}>
          <p className="eyebrow">What it opens</p>
          <h2>QIE's trust, used by people whose money lives elsewhere.</h2>
        </motion.div>
        <div className={styles.opens}>
          {OPENS.map((o, i) => (
            <motion.article key={o.title} className={styles.open} {...reveal(i * 0.1)}>
              <span className={styles.openTag}>{o.tag}</span>
              <h3>{o.title}</h3>
              <p className={styles.modeBody}>{o.body}</p>
              <p className={styles.openNote}>{o.note}</p>
              <a href={o.href} target="_blank" rel="noreferrer" className={styles.textLink}>
                {o.cta} →
              </a>
            </motion.article>
          ))}
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <motion.div className={styles.trust} {...reveal()}>
          <div>
            <p className="eyebrow">Trust, stated plainly</p>
            <h2>What you do not have to trust, and what you still do.</h2>
            <p className={styles.muted}>
              Landfall is a hashlocked exchange between you and a filler. It is not trustless, and it does not pretend to be. Every assumption is written down and tested,
              including the ones that would cost you if they failed.
            </p>
            <Link to="/docs/security" className={styles.textLink}>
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
                <li>USDC's issuer, and QUSDC's bridge keys on QIE (two externally owned accounts, disclosed in full).</li>
                <li>Your browser keeps the session until settlement, or you keep the recovery file.</li>
              </ul>
            </div>
          </div>
        </motion.div>
      </section>

      <section className={`container ${styles.section}`}>
        <div className={styles.build}>
          <motion.div {...reveal()}>
            <p className="eyebrow">For QIE apps</p>
            <h2>Accept USDC from other chains in the stack you already use.</h2>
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
            </div>
          </motion.div>
          <motion.div className={styles.code} {...reveal(0.1)}>
            <CodeTabs tabs={SNIPPETS} />
          </motion.div>
        </div>
      </section>

      <section className={`container ${styles.section}`}>
        <motion.div className={`glass ${styles.final}`} {...reveal()}>
          <h2>
            The next million QIE users already hold USDC. <span className="gradient-text">Let them land.</span>
          </h2>
          <div className={styles.ctas}>
            <ButtonLink to="/app" size="lg">
              Launch app
            </ButtonLink>
            <ButtonLink to="/tour" size="lg" variant="ghost">
              Take the 12-minute tour
            </ButtonLink>
          </div>
        </motion.div>
      </section>
    </>
  );
}

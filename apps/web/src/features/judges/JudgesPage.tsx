import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";

import { FAUCETS, NETWORKS, addressUrl } from "../../config/networks";
import { Badge } from "../../ui/Badge";
import { ButtonLink } from "../../ui/Button";
import { Hash } from "../../ui/Hash";
import { Panel } from "../../ui/Panel";
import styles from "./JudgesPage.module.css";

const KEY = "landfall.judge.done";

interface Step {
  id: string;
  title: string;
  time: string;
  body: ReactNode;
}

const testnet = NETWORKS.testnet;

const STEPS: Step[] = [
  {
    id: "setup",
    title: "Get 1–20 test USDC on Base Sepolia",
    time: "2 min",
    body: (
      <>
        <p>
          Open the <a href={FAUCETS.usdc.url} target="_blank" rel="noreferrer">Circle faucet</a>, choose <strong>Base Sepolia</strong> and paste your wallet address. That
          is the only thing you need: <strong>no ETH and no QIE</strong>. Landfall pays every gas fee on Base, and delivers QIE for gas with your first transfer.
        </p>
      </>
    ),
  },
  {
    id: "arrive",
    title: "Arrive: land on QIE with tQUSDC and gas",
    time: "1 min",
    body: (
      <>
        <p>
          Open <Link to="/app?kind=arrive&amount=1">Send → Arrive</Link>, connect, review and sign once. Watch the route: locked on Base, filled on QIE, claimed by your
          browser, landed. Then open your address on the <a href={testnet.qie.explorer} target="_blank" rel="noreferrer">QIE testnet explorer</a>: 0.997 tQUSDC and 0.01 QIE.
        </p>
      </>
    ),
  },
  {
    id: "pay",
    title: "Pay a QIE ID",
    time: "1 min",
    body: (
      <p>
        <Link to="/app?kind=pay&name=bola.qie&amount=1">Pay bola.qie</Link> (free-ID registry) or <Link to="/app?kind=pay&name=ada.qie&amount=1">ada.qie</Link> (paid-ID
        registry). The name resolves on both QIE endpoints before you sign; the address it resolved to is bound into what you sign.
      </p>
    ),
  },
  {
    id: "action",
    title: "Complete an application action, then watch one refuse",
    time: "2 min",
    body: (
      <p>
        <Link to="/app?kind=action&adapter=TestMerchantAdapter&invoice=INV-JUDGE&amount=1">Pay a merchant invoice</Link> on QIE from Base. Then try{" "}
        <Link to="/app?kind=action&adapter=TestRejectingAdapter&amount=1">the refusing app</Link> with "deliver to me" ticked: the preview warns before anything is
        revealed, and the tQUSDC is delivered to you instead. Nothing is stuck. (On mainnet the action is an Imole solar installment.)
      </p>
    ),
  },
  {
    id: "leave",
    title: "Leave QIE: send it back to Base",
    time: "1 min",
    body: (
      <p>
        Open <Link to="/app?direction=depart">Send → From QIE</Link> and send 0.5 tQUSDC back to Base Sepolia. QUSDC has no signature-based transfer, so this way you
        approve and lock on QIE yourself, paid with the QIE delivered in step 2. The same hashlock and refunds apply, and USDC arrives on Base Sepolia.
      </p>
    ),
  },
  {
    id: "break",
    title: "Try to lose it",
    time: "3 min",
    body: (
      <ul>
        <li>Close the tab right after signing, reopen <Link to="/activity">Activity</Link>: it resumes and settles.</li>
        <li>Download the recovery file from an intent, open another browser, import it on <Link to="/recover">Recover</Link>: it finishes there.</li>
        <li>On Recover, search your address with no file at all: every lock you made is listed, with its status.</li>
      </ul>
    ),
  },
  {
    id: "evidence",
    title: "Check the evidence",
    time: "2 min",
    body: (
      <p>
        The <Link to="/transparency">Transparency</Link> page links every mainnet receipt: from Base, Ethereum, Arbitrum and OP Mainnet, to a QIE ID, into Imole, a forced fallback, and back out of QIE. It
        separates local, fork, testnet and mainnet results. Fork suites run the contracts against real USDC on Base and real QUSDC, QIE ID and Imole on QIE, and every
        defect that live conditions exposed is written up with its fix.
      </p>
    ),
  },
];

const CODE = [
  ["contracts/evm/src/source/SourceEscrow.sol", "Base, Ethereum, Arbitrum, OP: lock via one EIP-3009 signature, claim with the secret, permissionless refund"],
  ["contracts/evm/src/destination/DestinationExecutor.sol", "QIE: fill, claim (execute or deliver), refund; no owner"],
  ["packages/sdk/src/decide.ts", "The depositor's safety rules: when the browser may reveal, in one pure function"],
  ["services/filler/src/engine.ts", "Filler, relayer and keeper: lock, fill, redeem, refund, resubmit leaked claims"],
  ["docs/security/settlement-guarantees.md", "Guarantees G1–G6, what each party can lose, and under which assumption"],
];

export function JudgesPage() {
  const [done, setDone] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify([...done]));
    } catch {
      // Progress is a convenience only.
    }
  }, [done]);
  const toggle = (id: string) => setDone((d) => (d.has(id) ? new Set([...d].filter((x) => x !== id)) : new Set([...d, id])));

  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.header}>
        <div>
          <p className="eyebrow">Guided tour · about 12 minutes</p>
          <h1>See it work, then try to break it.</h1>
          <p className={styles.lede}>
            Everything below runs on the <strong>testnet sandbox</strong>: Base Sepolia to QIE testnet, with test tokens. QIE testnet has no QUSDC, QIE ID or Imole, so the
            sandbox uses clearly labelled stand-ins; the real contracts are exercised in the fork suites and on mainnet.
          </p>
        </div>
        <div className={styles.progress} aria-live="polite">
          <span>{done.size}</span>/{STEPS.length}
        </div>
      </header>

      <div className={styles.layout}>
        <ol className={styles.steps}>
          {STEPS.map((step, i) => (
            <li key={step.id} className={`${styles.step} ${done.has(step.id) ? styles.done : ""}`}>
              <button type="button" className={styles.check} onClick={() => toggle(step.id)} aria-pressed={done.has(step.id)} aria-label={`Mark "${step.title}" done`}>
                {done.has(step.id) ? "✓" : i + 1}
              </button>
              <div className={styles.stepBody}>
                <div className={styles.stepHead}>
                  <h2>{step.title}</h2>
                  <span>{step.time}</span>
                </div>
                {step.body}
              </div>
            </li>
          ))}
        </ol>

        <aside className={styles.aside}>
          <Panel>
            <h2 className={styles.h2}>Deployed contracts</h2>
            <dl className={styles.contracts}>
              <dt>
                SourceEscrow <Badge tone="brass">Base Sepolia</Badge>
              </dt>
              <dd>
                <Hash value={testnet.source.escrow} href={addressUrl(testnet.source.explorer, testnet.source.escrow)} />
              </dd>
              <dt>
                DestinationExecutor <Badge tone="brass">QIE testnet</Badge>
              </dt>
              <dd>
                <Hash value={testnet.qie.executor} href={addressUrl(testnet.qie.explorer, testnet.qie.executor)} />
              </dd>
              {NETWORKS.mainnet.deployed ? (
                <>
                  <dt>
                    SourceEscrow <Badge tone="sea">Base</Badge>
                  </dt>
                  <dd>
                    <Hash value={NETWORKS.mainnet.source.escrow} href={addressUrl(NETWORKS.mainnet.source.explorer, NETWORKS.mainnet.source.escrow)} />
                  </dd>
                  <dt>
                    DestinationExecutor <Badge tone="sea">QIE</Badge>
                  </dt>
                  <dd>
                    <Hash value={NETWORKS.mainnet.qie.executor} href={addressUrl(NETWORKS.mainnet.qie.explorer, NETWORKS.mainnet.qie.executor)} />
                  </dd>
                </>
              ) : (
                <p className={styles.muted}>Mainnet Stage 1 addresses appear here once deployed.</p>
              )}
            </dl>
          </Panel>
          <Panel tone="sunken">
            <h2 className={styles.h2}>Where to read the code</h2>
            <ul className={styles.code}>
              {CODE.map(([path, what]) => (
                <li key={path}>
                  <code>{path}</code>
                  <span>{what}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <ButtonLink to="/app" size="lg" block>
            Open the sandbox
          </ButtonLink>
        </aside>
      </div>
    </div>
  );
}

import type { ActionRequest, Session } from "@landfall/sdk";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { type Address, isAddress, parseUnits } from "viem";

import { WalletButton } from "../../app/WalletButton";
import { DEPARTS, FAUCETS, type NetworkProfile, type SourceProfile, withSource } from "../../config/networks";
import { clientFor } from "../../lib/landfall";
import { duration, native, short, usdc } from "../../lib/format";
import { useNetwork } from "../../lib/network";
import { ensureChain, signTypedData, useWallet } from "../../lib/wallet";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Callout } from "../../ui/Callout";
import { Field } from "../../ui/Field";
import { Hash } from "../../ui/Hash";
import { Panel, Row } from "../../ui/Panel";
import { Segmented } from "../../ui/Segmented";
import { friendlyError } from "./errors";
import { normalizeName, useQieName, useRelayer, useUsdcBalance } from "./hooks";
import { RouteChart } from "./RouteChart";
import { stagesFor } from "./stages";
import { ChainPicker } from "./ChainPicker";
import { DepartFlow } from "./DepartFlow";
import styles from "./SendPage.module.css";

export type Kind = "arrive" | "pay" | "action";

export interface Draft {
  kind: Kind;
  amount: string;
  recipient: string;
  name: string;
  adapter: string;
  fields: Record<string, string>;
  acceptFallback: boolean;
  fallback: string;
  /** Deliver QIE for gas, paid for in the fee; null means the default for the kind (on for Arrive only). */
  gasDrop: boolean | null;
  /** The source chain the USDC leaves from (a SOURCE_CHAINS key). */
  source: string;
}

export const wantsGas = (draft: Draft) => draft.gasDrop ?? draft.kind === "arrive";

const ACTION_GAS = 250_000n;

export function draftFromParams(params: URLSearchParams, network: NetworkProfile): Draft {
  const kind = (["arrive", "pay", "action"] as const).find((k) => k === params.get("kind")) ?? "arrive";
  const adapter = network.adapters.find((a) => a.name === params.get("adapter"))?.name ?? network.adapters[0]?.name ?? "";
  const fields: Record<string, string> = {};
  for (const a of network.adapters) for (const f of a.fields) if (params.get(f.key)) fields[f.key] = params.get(f.key)!;
  return {
    kind,
    amount: params.get("amount") ?? "1",
    recipient: params.get("to") ?? "",
    name: params.get("name") ?? "",
    adapter,
    fields,
    acceptFallback: params.get("fallback") !== "refund",
    fallback: "",
    gasDrop: params.has("gas") ? params.get("gas") !== "no" : null,
    source: network.sources.find((s) => s.live && s.key === params.get("source"))?.key ?? network.source.key,
  };
}

export function actionOf(draft: Draft, network: NetworkProfile, account: Address): ActionRequest {
  if (draft.kind === "arrive") return { kind: "arrive", recipient: (draft.recipient || account) as Address };
  if (draft.kind === "pay") return { kind: "pay", name: normalizeName(draft.name) };
  const adapter = network.adapters.find((a) => a.name === draft.adapter)!;
  return { kind: "action", adapter: adapter.address, data: adapter.encode(draft.fields), gasLimit: ACTION_GAS };
}

/** The send flow shared by the full app and the embedded widget. */
export function SendFlow({ network: base, initial, onSubmitted, compact, lockKind }: { network: NetworkProfile; initial: Draft; onSubmitted(session: Session): void; compact?: boolean; lockKind?: boolean }) {
  const [draft, setDraft] = useState<Draft>(initial);
  // Memoized: the hooks below restart their polling whenever this object changes identity.
  const network = useMemo(() => withSource(base, draft.source as SourceProfile["key"]), [base, draft.source]);
  const wallet = useWallet();
  const relayer = useRelayer(network);
  const balance = useUsdcBalance(network, wallet.account);
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState<null | "quote" | "chain" | "sign" | "submit">(null);
  const [error, setError] = useState<string | null>(null);
  const resolution = useQieName(network, draft.kind === "pay" ? draft.name : "");
  const update = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
  };

  useEffect(() => setSession(null), [network.key, network.source.chainId, wallet.account]);

  const amount = useMemo(() => {
    try {
      return /^\d*\.?\d{0,6}$/.test(draft.amount) && Number(draft.amount) > 0 ? parseUnits(draft.amount, 6) : null;
    } catch {
      return null;
    }
  }, [draft.amount]);

  const policy = relayer?.policy;
  const amountError =
    amount === null
      ? "Enter an amount in USDC."
      : policy && amount < policy.minAmount
        ? `The minimum is ${usdc(policy.minAmount)} USDC.`
        : policy && amount > policy.maxAmount
          ? `Stage 1 caps an intent at ${usdc(policy.maxAmount)} USDC.`
          : balance !== null && amount > balance
            ? "More than your USDC balance."
            : null;
  const adapter = network.adapters.find((a) => a.name === draft.adapter);
  const targetError =
    draft.kind === "arrive" && draft.recipient && !isAddress(draft.recipient)
      ? "Not an address."
      : draft.kind === "pay" && resolution.state !== "resolved"
        ? "Enter a QIE ID that resolves."
        : draft.kind === "action" && !adapter
          ? "Choose an application."
          : null;
  const fallbackError = draft.fallback && !isAddress(draft.fallback) ? "Not an address." : null;
  const ready = Boolean(wallet.account && relayer?.online && !amountError && !targetError && !fallbackError);

  const review = async () => {
    if (!wallet.account || amount === null) return;
    setBusy("quote");
    setError(null);
    try {
      const prepared = await clientFor(network).prepare({
        depositor: wallet.account,
        amountIn: amount,
        action: actionOf(draft, network, wallet.account),
        fallbackRecipient: (draft.fallback || wallet.account) as Address,
        acceptFallback: draft.kind === "arrive" ? false : draft.acceptFallback,
        gasDrop: wantsGas(draft),
      });
      setSession(prepared);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const signAndSend = async () => {
    if (!session) return;
    const client = clientFor(network);
    setError(null);
    try {
      setBusy("chain");
      await ensureChain(network);
      setBusy("sign");
      const signature = await signTypedData(client.authorization(session) as Parameters<typeof signTypedData>[0]);
      const signed = await client.attachSignature(session.id, signature);
      setBusy("submit");
      try {
        await client.submit(signed.id);
      } catch {
        // Signed and saved: the tracker resubmits until the authorization's lock deadline.
      }
      onSubmitted(signed);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const busyLabel = { quote: "Getting a quote", chain: `Switching to ${network.source.name}`, sign: "Confirm in your wallet", submit: "Handing to the relayer" };

  return (
    <div className={`${styles.flow} ${compact ? styles.compactFlow : ""}`}>
      <AnimatePresence mode="wait" initial={false}>
        {!session ? (
          <motion.div key="compose" className={styles.stack} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }}>
            {!lockKind && (
              <Segmented
                size="lg"
                label="What to do on QIE"
                value={draft.kind}
                onChange={(kind) => update({ kind })}
                options={[
                  { value: "arrive", label: "Arrive", detail: `${network.qie.token.symbol} + gas` },
                  { value: "pay", label: "Pay", detail: "a QIE ID" },
                  { value: "action", label: "Actions", detail: "in a QIE app", disabled: network.adapters.length === 0 },
                ]}
              />
            )}

            <ChainPicker sources={network.sources} value={draft.source} onChange={(source) => update({ source })} />
            {(network.source.key === "ethereum" || network.source.key === "sepolia") && (
              <p className={styles.chainNote}>Ethereum's gas makes each payment cost about $0.07 today (7% of 1 USDC on mainnet), so it suits larger amounts. The review shows the exact fee.</p>
            )}

            <div>
              <Field
                large
                label="You send"
                inputMode="decimal"
                value={draft.amount}
                onChange={(e) => update({ amount: e.target.value.replace(",", ".") })}
                suffix={`USDC · ${network.source.name}`}
                error={draft.amount && amountError && amount !== null ? amountError : undefined}
              />
              <div className={styles.balance}>
                {wallet.account ? (
                  balance === null ? (
                    <span>Reading balance…</span>
                  ) : (
                    <>
                      <span>Balance {usdc(balance)} USDC</span>
                      {balance > 0n && (
                        <button type="button" onClick={() => update({ amount: (Number(policy && balance > policy.maxAmount ? policy.maxAmount : balance) / 1e6).toString() })}>
                          Max
                        </button>
                      )}
                      {balance === 0n && network.testTokens && (
                        <a href={FAUCETS.usdc.url} target="_blank" rel="noreferrer">
                          Get test USDC →
                        </a>
                      )}
                    </>
                  )
                ) : (
                  <span>Connect a wallet to see your balance.</span>
                )}
              </div>
            </div>

            {draft.kind === "arrive" && (
              <Field
                label="Receive on QIE at"
                mono
                placeholder={wallet.account ?? "0x…"}
                value={draft.recipient}
                onChange={(e) => update({ recipient: e.target.value.trim() })}
                hint="Leave empty to arrive at your own address. Gas for your first QIE transactions comes with it."
                error={draft.recipient ? (targetError ?? undefined) : undefined}
              />
            )}

            {draft.kind === "pay" && (
              <div className={styles.stackTight}>
                <Field
                  label="QIE ID"
                  placeholder="name.qie"
                  value={draft.name}
                  onChange={(e) => update({ name: e.target.value })}
                  suffix={
                    resolution.state === "resolving" ? "resolving…" : resolution.state === "resolved" ? <span className={styles.ok}>✓ {short(resolution.address)}</span> : resolution.state === "unknown" ? "not found" : resolution.state === "unavailable" ? "network busy" : ""
                  }
                  error={resolution.state === "unknown" ? `${normalizeName(draft.name)} is not a QIE ID.` : undefined}
                  hint="Resolved on every QIE endpoint now, and again at settlement. If it changes after you sign, the new address is never paid."
                />
                {network.sampleNames.length > 0 && (
                  <div className={styles.chips}>
                    <span>Sandbox names:</span>
                    {network.sampleNames.map((n) => (
                      <button key={n} type="button" onClick={() => update({ name: n })}>
                        {n}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {draft.kind === "action" && (
              <div className={styles.stackTight}>
                <div className={styles.apps} role="radiogroup" aria-label="Application">
                  {network.adapters.map((a) => (
                    <button key={a.name} type="button" role="radio" aria-checked={draft.adapter === a.name} className={`${styles.app} ${draft.adapter === a.name ? styles.appActive : ""}`} onClick={() => update({ adapter: a.name })}>
                      <span className={styles.appName}>
                        {a.app}
                        {a.demonstratesFallback && <Badge tone="brass">demo</Badge>}
                      </span>
                      <strong>{a.title}</strong>
                      <span className={styles.appBody}>{a.description}</span>
                    </button>
                  ))}
                </div>
                {adapter?.fields.map((f) => (
                  <Field key={f.key} label={f.label} placeholder={f.placeholder} hint={f.hint} value={draft.fields[f.key] ?? ""} onChange={(e) => update({ fields: { ...draft.fields, [f.key]: e.target.value } })} />
                ))}
              </div>
            )}

            {draft.kind !== "arrive" && (
              <label className={styles.check}>
                <input type="checkbox" checked={draft.acceptFallback} onChange={(e) => update({ acceptFallback: e.target.checked })} />
                <span>
                  <strong>If it cannot execute, deliver to me.</strong> Otherwise your browser will not reveal, and the USDC refunds on {network.source.name} after expiry.
                </span>
              </label>
            )}

            <label className={styles.check}>
              <input type="checkbox" checked={wantsGas(draft)} onChange={(e) => update({ gasDrop: e.target.checked })} />
              <span>
                <strong>Include QIE for gas.</strong>{" "}
                {draft.kind === "arrive"
                  ? "Enough for your first transactions on QIE, so you never have to buy QIE first. Paid for in the fee."
                  : "Only if you plan to transact on QIE yourself afterwards. Paid for in the fee; leave it off to just pay."}
              </span>
            </label>

            <details className={styles.advanced}>
              <summary>Advanced</summary>
              <Field
                label="Your fallback address on QIE"
                mono
                placeholder={wallet.account ?? "0x…"}
                value={draft.fallback}
                onChange={(e) => update({ fallback: e.target.value.trim() })}
                error={fallbackError ?? undefined}
                hint="Where delivery goes if the action or name cannot be honoured. Defaults to your wallet address; set it explicitly if you use a smart wallet."
              />
            </details>

            {error && <Callout tone="danger">{error}</Callout>}
            {relayer && !relayer.online && <Callout tone="warn" title="The relayer is offline">Quotes are unavailable right now. Nothing can be signed until it is back.</Callout>}

            {wallet.account ? (
              <Button size="lg" block onClick={review} disabled={!ready} busy={busy === "quote"}>
                {busy === "quote" ? busyLabel.quote : "Review"}
              </Button>
            ) : (
              <div className={styles.connect}>
                <WalletButton size="lg" />
                <span>One signature on {network.source.name}. No ETH needed.</span>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div key="review" className={styles.stack} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: 0.2 }}>
            <Review session={session} network={network} draft={draft} />
            {error && <Callout tone="danger">{error}</Callout>}
            <div className={styles.actions}>
              <Button variant="ghost" size="lg" onClick={() => setSession(null)} disabled={busy !== null}>
                Back
              </Button>
              <Button size="lg" block onClick={signAndSend} busy={busy !== null}>
                {busy ? busyLabel[busy] : "Sign and send"}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Review({ session, network, draft }: { session: Session; network: NetworkProfile; draft: Draft }) {
  const i = session.intent;
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Number(i.timing.lockDeadline) - now;
  const target =
    draft.kind === "arrive" ? (
      <Hash value={i.action.recipient} />
    ) : draft.kind === "pay" ? (
      <span>
        {i.action.name} → <Hash value={i.action.recipient} />
      </span>
    ) : (
      (network.adapters.find((a) => a.address.toLowerCase() === i.action.adapter.toLowerCase())?.app ?? short(i.action.adapter))
    );

  return (
    <div className={styles.review}>
      <div className={styles.reviewHead}>
        <p className="eyebrow">Review · one signature</p>
        <h2>
          {usdc(i.destination.amountOut, 2)} <span>{network.qie.token.symbol}</span>
        </h2>
        <p className={styles.reviewSub}>
          {i.destination.gasDrop > 0n ? `plus ${native(i.destination.gasDrop)} QIE for gas, on ${network.qie.name}` : `on ${network.qie.name}, no gas included`}
        </p>
      </div>
      <dl>
        <Row label="You sign for">{usdc(i.source.amountIn)} USDC on {network.source.name}</Row>
        <Row label={draft.kind === "arrive" ? "Arrives at" : draft.kind === "pay" ? "Pays" : "Application"}>{target}</Row>
        <Row label="Fee">
          <FeeBreakdown session={session} network={network} />
        </Row>
        <Row label="If it cannot execute">{draft.kind === "arrive" ? "not applicable" : session.acceptFallback ? "deliver to me" : "refund on Base"}</Row>
        <Row label="Claim window">{duration(Number(i.timing.dstExpiry - i.timing.fillDeadline))} after the fill deadline</Row>
        <Row label="If no fill arrives">refundable from {new Date(Number(i.timing.srcExpiry) * 1000).toLocaleTimeString()}</Row>
      </dl>
      <ul className={styles.assurances}>
        <li>The signature authorizes exactly this transfer into the escrow: no approval, no gas.</li>
        <li>Your secret was created in this browser and stays here until every QIE endpoint shows a matching fill.</li>
        <li>No owner can pause, redirect or upgrade the contracts.</li>
      </ul>
      <p className={left < 60 ? styles.deadlineLow : styles.deadline}>{left > 0 ? `Sign within ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "This quote has lapsed; go back for a new one."}</p>
    </div>
  );
}

const costLabels = (network: NetworkProfile): [keyof NonNullable<Session["costs"]>, string][] => [
  ["sourceGas", network.direction === "depart" ? `${network.source.name} gas: repayment` : `${network.source.name} gas: lock and repayment`],
  ["destinationGas", `${network.qie.name} gas: delivery`],
  ["claimGas", `${network.qie.name} gas: your one-time claim`],
  ["gasDrop", `${network.qie.native} delivered for gas`],
  ["rebalancing", `Moving liquidity back to ${network.qie.name}`],
  ["margin", "Filler margin"],
];

/** The fee, itemized as the filler quoted it: every part is a cost someone pays, none is a subsidy. */
export function FeeBreakdown({ session, network }: { session: Session; network: NetworkProfile }) {
  const fee = session.intent.source.amountIn - session.intent.destination.amountOut;
  if (!session.costs) return <>{usdc(fee, 4)} {network.source.symbol}</>;
  const costs = session.costs;
  return (
    <details className={styles.fee}>
      <summary>
        {usdc(fee, 4)} {network.source.symbol} <span>({((Number(fee) / Number(session.intent.source.amountIn)) * 100).toFixed(2)}%)</span>
      </summary>
      <dl>
        {costLabels(network).filter(([key]) => costs[key] > 0n).map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{usdc(costs[key], 4)}</dd>
          </div>
        ))}
      </dl>
      {session.prices && (
        <p>
          Priced from live mainnet conditions: ETH ${session.prices.ethUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}, QIE ${session.prices.qieUsd.toFixed(4)}.
        </p>
      )}
    </details>
  );
}

export function SendPage() {
  const network = useNetwork();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const initial = useMemo(() => draftFromParams(params, network), [params, network]);
  const depart = DEPARTS[network.key];
  const [direction, setDirection] = useState<"arrive" | "depart">(params.get("direction") === "depart" ? "depart" : "arrive");
  const leaving = direction === "depart" && depart !== undefined;
  const served = leaving ? depart : network;
  const relayer = useRelayer(served);

  return (
    <div className={`container ${styles.page}`}>
      <div className={styles.layout}>
        <div>
          <div className={styles.heading}>
            <p className="eyebrow">{leaving ? `Leave ${depart.source.name}` : "Send to QIE"}</p>
            {depart && (
              <Segmented<"arrive" | "depart">
                size="sm"
                label="Direction"
                value={leaving ? "depart" : "arrive"}
                onChange={setDirection}
                options={[
                  { value: "arrive", label: "To QIE" },
                  { value: "depart", label: "From QIE" },
                ]}
              />
            )}
          </div>
          <h1 className={styles.title}>
            {leaving ? (
              <>
                Your {depart.source.symbol}, <em>out</em> to {depart.qie.name}.
              </>
            ) : (
              <>
                Your USDC, <em>done</em> on QIE.
              </>
            )}
          </h1>
          <Panel className={styles.card}>
            {leaving ? (
              <DepartFlow key={depart.key} network={depart} onSubmitted={(s) => navigate(`/app/${s.id}`)} />
            ) : network.deployed ? (
              <SendFlow key={network.key} network={network} initial={initial} onSubmitted={(s) => navigate(`/app/${s.id}`)} />
            ) : (
              <Callout tone="info" title={`${network.label} is not deployed yet`}>
                Switch to the testnet sandbox to try Landfall end to end.
              </Callout>
            )}
          </Panel>
        </div>
        <aside className={styles.aside}>
          <Panel tone="sunken">
            <RouteChart reached={new Set()} active="signed" compact from={served.source.name} to={served.qie.name} stages={stagesFor(served)} />
            {leaving ? (
              <ol className={styles.steps}>
                <li>
                  <strong>You approve and lock</strong> on {depart.source.name}: two transactions, for exactly this amount.
                </li>
                <li>
                  <strong>A filler delivers USDC on {depart.qie.name}</strong>, with ETH for gas if you want it.
                </li>
                <li>
                  <strong>Your browser claims</strong> once every endpoint agrees. If nothing arrives, the {depart.source.symbol} refunds on {depart.source.name}.
                </li>
              </ol>
            ) : (
            <ol className={styles.steps}>
              <li>
                <strong>You sign once</strong> on {network.source.name}. A USDC authorization, not an approval.
              </li>
              <li>
                <strong>The relayer locks it</strong> in an escrow with no owner, and pays the gas.
              </li>
              <li>
                <strong>A filler delivers on QIE</strong>, with gas for you if you want it.
              </li>
              <li>
                <strong>Your browser claims</strong> once every endpoint agrees. If nothing arrives, the USDC refunds.
              </li>
            </ol>
            )}
          </Panel>
          <div className={styles.status}>
            <span className={`${styles.dot} ${relayer?.online ? styles.dotOn : relayer ? styles.dotOff : ""}`} />
            {relayer === null ? "Checking relayer…" : relayer.online ? `Relayer online · ${usdc(relayer.inventory ?? 0n, 0)} ${served.qie.token.symbol} ready to fill on ${served.qie.name}` : "Relayer offline"}
          </div>
        </aside>
      </div>
    </div>
  );
}

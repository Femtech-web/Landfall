import type { Session } from "@landfall/sdk";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { type Address, createPublicClient, fallback, http, isAddress, parseUnits } from "viem";

import { WalletButton } from "../../app/WalletButton";
import type { NetworkProfile } from "../../config/networks";
import { duration, native, usdc } from "../../lib/format";
import { clientFor, rememberLockTx } from "../../lib/landfall";
import { ensureChain, sendTransaction, useWallet } from "../../lib/wallet";
import { Button } from "../../ui/Button";
import { Callout } from "../../ui/Callout";
import { Field } from "../../ui/Field";
import { Hash } from "../../ui/Hash";
import { Row } from "../../ui/Panel";
import { friendlyError } from "./errors";
import { useRelayer, useUsdcBalance } from "./hooks";
import { FeeBreakdown } from "./SendPage";
import styles from "./SendPage.module.css";

type Busy = "quote" | "chain" | "approve" | "lock" | "submit";

/**
 * Leaving QIE: QUSDC on QIE out to USDC on Base. QUSDC has neither EIP-3009 nor a permit, so the depositor sends two
 * transactions on QIE (approve, then lock) instead of signing; everything after the lock is the same protocol.
 */
export function DepartFlow({ network, onSubmitted }: { network: NetworkProfile; onSubmitted(session: Session): void }) {
  const wallet = useWallet();
  const relayer = useRelayer(network);
  const balance = useUsdcBalance(network, wallet.account);
  const [amountText, setAmountText] = useState("1");
  const [recipient, setRecipient] = useState("");
  const [gas, setGas] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const symbol = network.source.symbol;
  const src = network.source.name;
  const dst = network.qie.name;

  useEffect(() => setSession(null), [network.key, wallet.account]);

  const amount = useMemo(() => {
    try {
      return /^\d*\.?\d{0,6}$/.test(amountText) && Number(amountText) > 0 ? parseUnits(amountText, 6) : null;
    } catch {
      return null;
    }
  }, [amountText]);

  const policy = relayer?.policy;
  const amountError =
    amount === null
      ? `Enter an amount in ${symbol}.`
      : policy && amount < policy.minAmount
        ? `The minimum is ${usdc(policy.minAmount)} ${symbol}.`
        : policy && amount > policy.maxAmount
          ? `Stage 1 caps an intent at ${usdc(policy.maxAmount)} ${symbol}.`
          : balance !== null && amount > balance
            ? `More than your ${symbol} balance.`
            : null;
  const recipientError = recipient && !isAddress(recipient) ? "Not an address." : null;
  const ready = Boolean(wallet.account && relayer?.online && !amountError && !recipientError);

  const review = async () => {
    if (!wallet.account || amount === null) return;
    setBusy("quote");
    setError(null);
    try {
      const prepared = await clientFor(network).prepare({
        depositor: wallet.account,
        amountIn: amount,
        action: { kind: "arrive", recipient: (recipient || wallet.account) as Address },
        fallbackRecipient: wallet.account,
        acceptFallback: false,
        gasDrop: gas,
      });
      setSession(prepared);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const lockAndSend = async () => {
    if (!session || !wallet.account) return;
    const client = clientFor(network);
    const reader = createPublicClient({ transport: fallback(network.source.rpcUrls.map((u) => http(u))) });
    setError(null);
    try {
      setBusy("chain");
      await ensureChain(network);
      const [approve, lock] = client.lockCalls(session);
      for (const [step, call] of [["approve", approve!], ["lock", lock!]] as const) {
        setBusy(step);
        // QIE's estimates leave no headroom. The lock can only be estimated once the approval is mined.
        const limit = ((await reader.estimateGas({ account: wallet.account, ...call })) * 13n) / 10n;
        const hash = await sendTransaction(network, { ...call, gas: limit });
        const receipt = await reader.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`The ${step} transaction reverted on ${src}.`);
        if (step === "lock") rememberLockTx(session.id, hash);
      }
      const locked = await client.confirmLock(session.id);
      setBusy("submit");
      try {
        await client.submit(locked.id);
      } catch {
        // Locked and saved: the tracker hands it to the filler again.
      }
      onSubmitted(locked);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const busyLabel: Record<Busy, string> = {
    quote: "Getting a quote",
    chain: `Switching to ${src}`,
    approve: "Approve in your wallet · 1 of 2",
    lock: "Lock in your wallet · 2 of 2",
    submit: "Handing to the filler",
  };

  return (
    <div className={styles.flow}>
      <AnimatePresence mode="wait" initial={false}>
        {!session ? (
          <motion.div key="compose" className={styles.stack} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }}>
            <div>
              <Field large label="You send" inputMode="decimal" value={amountText} onChange={(e) => {
                  setAmountText(e.target.value.replace(",", "."));
                  setError(null);
                }} suffix={`${symbol} · ${src}`} error={amountText && amountError && amount !== null ? amountError : undefined} />
              <div className={styles.balance}>
                {wallet.account ? (
                  balance === null ? (
                    <span>Reading balance…</span>
                  ) : (
                    <>
                      <span>
                        Balance {usdc(balance)} {symbol}
                      </span>
                      {balance > 0n && (
                        <button type="button" onClick={() => setAmountText((Number(policy && balance > policy.maxAmount ? policy.maxAmount : balance) / 1e6).toString())}>
                          Max
                        </button>
                      )}
                    </>
                  )
                ) : (
                  <span>Connect a wallet to see your balance.</span>
                )}
              </div>
            </div>

            <Field
              label={`Receive on ${dst} at`}
              mono
              placeholder={wallet.account ?? "0x…"}
              value={recipient}
              onChange={(e) => {
                setRecipient(e.target.value.trim());
                setError(null);
              }}
              hint={`Leave empty to receive at your own address. USDC arrives on ${dst}.`}
              error={recipientError ?? undefined}
            />

            <label className={styles.check}>
              <input type="checkbox" checked={gas} onChange={(e) => setGas(e.target.checked)} />
              <span>
                <strong>Include ETH for gas on {dst}.</strong> Enough for a few transactions there, so the USDC is usable at once. Paid for in the fee.
              </span>
            </label>

            {error && <Callout tone="danger">{error}</Callout>}
            {relayer && !relayer.online && <Callout tone="warn" title="The filler is offline">Quotes are unavailable right now. Nothing can be locked until it is back.</Callout>}

            {wallet.account ? (
              <Button size="lg" block onClick={review} disabled={!ready} busy={busy === "quote"}>
                {busy === "quote" ? busyLabel.quote : "Review"}
              </Button>
            ) : (
              <div className={styles.connect}>
                <WalletButton size="lg" />
                <span>
                  Two transactions on {src}, approve and lock, paid in {network.source.native}.
                </span>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div key="review" className={styles.stack} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: 0.2 }}>
            <DepartReview session={session} network={network} />
            {error && <Callout tone="danger">{error}</Callout>}
            <div className={styles.actions}>
              <Button variant="ghost" size="lg" onClick={() => setSession(null)} disabled={busy !== null}>
                Back
              </Button>
              <Button size="lg" block onClick={lockAndSend} busy={busy !== null}>
                {busy ? busyLabel[busy] : "Approve and lock"}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function DepartReview({ session, network }: { session: Session; network: NetworkProfile }) {
  const i = session.intent;
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Number(i.timing.lockDeadline) - now;

  return (
    <div className={styles.review}>
      <div className={styles.reviewHead}>
        <p className="eyebrow">Review · two transactions on {network.source.name}</p>
        <h2>
          {usdc(i.destination.amountOut, 2)} <span>{network.qie.token.symbol}</span>
        </h2>
        <p className={styles.reviewSub}>{i.destination.gasDrop > 0n ? `plus ${native(i.destination.gasDrop, 6)} ETH for gas, on ${network.qie.name}` : `on ${network.qie.name}, no gas included`}</p>
      </div>
      <dl>
        <Row label="You lock">
          {usdc(i.source.amountIn)} {network.source.symbol} on {network.source.name}
        </Row>
        <Row label="Arrives at">
          <Hash value={i.action.recipient} />
        </Row>
        <Row label="Fee">
          <FeeBreakdown session={session} network={network} />
        </Row>
        <Row label="Claim window">{duration(Number(i.timing.dstExpiry - i.timing.fillDeadline))} after the fill deadline</Row>
        <Row label="If no fill arrives">refundable on {network.source.name} from {new Date(Number(i.timing.srcExpiry) * 1000).toLocaleTimeString()}</Row>
      </dl>
      <ul className={styles.assurances}>
        <li>The approval covers exactly this amount, for this escrow only. {network.source.symbol} has no signature-based transfer, so you send the lock yourself.</li>
        <li>Your secret was created in this browser and stays here until every {network.qie.name} endpoint shows a matching fill.</li>
        <li>No owner can pause, redirect or upgrade the contracts.</li>
      </ul>
      <p className={left < 60 ? styles.deadlineLow : styles.deadline}>{left > 0 ? `Lock within ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "This quote has lapsed; go back for a new one."}</p>
    </div>
  );
}

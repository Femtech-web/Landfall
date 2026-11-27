import { sourceEscrowAbi } from "@landfall/protocol";
import { ChainReader, RecoveryError, type SourceStatus, importRecovery } from "@landfall/sdk";
import { type ChangeEvent, type DragEvent, useState } from "react";
import { useNavigate } from "react-router";
import { type Address, type Hex, encodeFunctionData, isAddress } from "viem";

import { txUrl } from "../../config/networks";
import { dateTime, usdc } from "../../lib/format";
import { sessionStore } from "../../lib/landfall";
import { useNetwork } from "../../lib/network";
import { sendTransaction, useWallet, walletErrorMessage } from "../../lib/wallet";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Callout } from "../../ui/Callout";
import { Field } from "../../ui/Field";
import { Hash } from "../../ui/Hash";
import { Panel } from "../../ui/Panel";
import { networkOf } from "../send/useIntent";
import styles from "./RecoverPage.module.css";

interface Lock {
  id: Hex;
  amount: bigint;
  expiry: bigint;
  status: SourceStatus;
}

const SEARCH_HOURS = 6;

function ImportFile() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const load = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const session = importRecovery(await file.text());
      if (!networkOf(session)) throw new RecoveryError("this file is for a network this app does not serve");
      await sessionStore.put(session);
      navigate(`/app/${session.id}`);
    } catch (e) {
      setError(e instanceof RecoveryError ? `Rejected: ${e.message}.` : "That file could not be read.");
    }
  };

  return (
    <Panel>
      <p className="eyebrow">01 · Recovery file</p>
      <h2 className={styles.h2}>Finish from a recovery file</h2>
      <p className={styles.muted}>The file is verified before use: the intent id, hashlock, claim key and action data must all match, or it is rejected.</p>
      <label
        className={`${styles.drop} ${over ? styles.dropOver : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          void load(e.dataTransfer.files[0]);
        }}
      >
        <input type="file" accept="application/json,.json" className="sr-only" onChange={(e: ChangeEvent<HTMLInputElement>) => void load(e.target.files?.[0])} />
        <strong>Drop a .recovery.json file</strong>
        <span>or click to choose one. It stays in this browser.</span>
      </label>
      {error && <Callout tone="danger">{error}</Callout>}
    </Panel>
  );
}

function FindLocks() {
  const network = useNetwork();
  const wallet = useWallet();
  const [address, setAddress] = useState("");
  const [locks, setLocks] = useState<Lock[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Record<string, Hex>>({});
  const [depth, setDepth] = useState(1);
  const target = (address || wallet.account || "") as Address;

  const search = async (factor = depth) => {
    if (!isAddress(target)) return;
    setBusy(true);
    setError(null);
    try {
      const reader = new ChainReader({
        source: { chainId: network.source.chainId, rpcUrls: network.source.rpcUrls, escrow: network.source.escrow },
        qie: { chainId: network.qie.chainId, rpcUrls: network.qie.rpcUrls, executor: network.qie.executor, quorum: 1 },
      });
      setLocks((await reader.locksOf(target, await reader.sourceBlockSecondsAgo(SEARCH_HOURS * factor * 3600))).reverse());
    } catch (e) {
      setError(`The search failed: ${(e as Error).message.split("\n")[0]}`);
    } finally {
      setBusy(false);
    }
  };

  const refund = async (lock: Lock) => {
    setError(null);
    try {
      const data = encodeFunctionData({ abi: sourceEscrowAbi, functionName: "refund", args: [lock.id] });
      const hash = await sendTransaction(network, { to: network.source.escrow, data });
      setSent((s) => ({ ...s, [lock.id]: hash }));
    } catch (e) {
      setError(walletErrorMessage(e));
    }
  };

  const now = Math.floor(Date.now() / 1000);
  return (
    <Panel>
      <p className="eyebrow">02 · No file at all</p>
      <h2 className={styles.h2}>Find locks by address</h2>
      <p className={styles.muted}>
        Every lock is visible on {network.source.name} by its depositor alone. Once a lock expires, anyone may refund it to its depositor; no secret is needed.
      </p>
      <div className={styles.searchRow}>
        <Field label="Depositor address" mono placeholder={wallet.account ?? "0x…"} value={address} onChange={(e) => setAddress(e.target.value.trim())} error={address && !isAddress(address) ? "Not an address." : undefined} />
        <Button variant="secondary" onClick={() => void search()} busy={busy} disabled={!isAddress(target)}>
          Search
        </Button>
      </div>
      {error && <Callout tone="danger">{error}</Callout>}
      {locks && (
        <div className={styles.results}>
          {locks.length === 0 && <p className={styles.muted}>No locks in the last {SEARCH_HOURS * depth} hours.</p>}
          {locks.map((lock) => {
            const refundable = lock.status === "locked" && now >= Number(lock.expiry);
            return (
              <div key={lock.id} className={styles.lock}>
                <div>
                  <Hash value={lock.id} />
                  <span className={styles.lockMeta}>
                    {usdc(lock.amount)} USDC · {lock.status === "locked" ? (refundable ? "refundable now" : `refundable from ${dateTime(Number(lock.expiry))}`) : lock.status}
                  </span>
                </div>
                <div className={styles.lockActions}>
                  <Badge tone={lock.status === "claimed" ? "sea" : lock.status === "locked" ? "brass" : "neutral"}>{lock.status === "claimed" ? "settled" : lock.status}</Badge>
                  {sent[lock.id] ? (
                    <Hash value={sent[lock.id]!} href={txUrl(network.source.explorer, sent[lock.id]!)} />
                  ) : (
                    refundable && (
                      <Button size="sm" onClick={() => void refund(lock)} disabled={!wallet.account}>
                        Refund
                      </Button>
                    )
                  )}
                </div>
              </div>
            );
          })}
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              setDepth(depth * 4);
              void search(depth * 4);
            }}
            disabled={busy}
          >
            Search further back
          </Button>
        </div>
      )}
    </Panel>
  );
}

export function RecoverPage() {
  const network = useNetwork();
  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.header}>
        <p className="eyebrow">Recover · {network.label}</p>
        <h1>Nothing can get stuck.</h1>
        <p className={styles.lede}>
          Every intent ends one of two ways: settled on QIE, or refunded on {network.source.name}. This page needs no Landfall server: it reads both chains directly, and the
          refund is a public call any wallet can send.
        </p>
      </header>
      <div className={styles.grid}>
        <ImportFile />
        <FindLocks />
      </div>
      <Panel tone="sunken" className={styles.cli}>
        <div>
          <p className="eyebrow">03 · Without this website</p>
          <h2 className={styles.h2}>The command-line recovery kit</h2>
          <p className={styles.muted}>The same recovery paths, from a terminal, using only public RPC endpoints.</p>
        </div>
        <pre>
          <code>{`landfall recover --network ${network.key} --file landfall-0x….recovery.json
landfall locks   --network ${network.key} --depositor 0xYourAddress
landfall refund  --network ${network.key} --id 0xLockId --payer-key-file key.json`}</code>
        </pre>
      </Panel>
    </div>
  );
}

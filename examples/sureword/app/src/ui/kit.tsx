import { createContext, useContext, useState, type ReactNode } from "react";
import type { Address, Hex } from "viem";

import type { Phase } from "../lib/commitment.js";
import { NETWORKS, type Network, type NetworkKey } from "../lib/config.js";
import { explain } from "../lib/chain.js";
import { short } from "../lib/format.js";
import { connect, disconnect, useWallet } from "../lib/wallet.js";

export const NetworkContext = createContext<{ network: Network; setNetwork: (k: NetworkKey) => void }>({
  network: NETWORKS.testnet,
  setNetwork: () => undefined,
});

export const useNetwork = () => useContext(NetworkContext);

export function Seal({ size = 56, label = "Sureword" }: { size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={label}>
      <circle cx="32" cy="32" r="30" fill="var(--seal)" />
      <circle cx="32" cy="32" r="24.5" fill="none" stroke="var(--seal-ink)" strokeWidth="1.2" strokeDasharray="2.2 2.2" opacity="0.85" />
      <path d="M21 33.5l7.2 7.2L44 24.5" fill="none" stroke="var(--seal-ink)" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Explorer({ hash, kind = "tx", children }: { hash: Hex | Address; kind?: "tx" | "address"; children?: ReactNode }) {
  const { network } = useNetwork();
  return (
    <a className="mono" href={`${network.explorer}/${kind}/${hash}`} target="_blank" rel="noreferrer">
      {children ?? short(hash, 8, 6)}
    </a>
  );
}

const PHASE_CHIP: Record<string, [string, string]> = {
  open: ["Open", "wait"],
  lapsable: ["Past delivery date", "quiet"],
  review: ["In review", "wait"],
  payment: ["Payment due", "wait"],
  overdue: ["Overdue", "miss"],
  missed: ["Missed", "miss"],
  Kept: ["Kept", "kept"],
  KeptLate: ["Kept late", "wait"],
  Rejected: ["Rejected", "quiet"],
  Lapsed: ["Lapsed", "quiet"],
  Cancelled: ["Cancelled", "quiet"],
};

export function PhaseChip({ phase }: { phase: Phase }) {
  const key =
    phase.kind === "final" ? (phase.status === "Kept" && phase.late ? "KeptLate" : phase.status) : phase.kind === "open" && phase.lapsable ? "lapsable" : phase.kind;
  const [label, tone] = PHASE_CHIP[key]!;
  return <span className={`chip ${tone}`}>{label}</span>;
}

export function WalletButton() {
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (wallet.account) {
    return (
      <div className="row" style={{ gap: 6 }}>
        <span className="pill" title={wallet.account}>
          <span className="dot" style={{ color: "var(--kept)" }} />
          {short(wallet.account)}
        </span>
        <button className="button ghost small" onClick={disconnect}>
          Disconnect
        </button>
      </div>
    );
  }
  return (
    <>
      <button className="button small" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Connect wallet
      </button>
      {open && (
        <div className="sheet wallet-menu" role="menu">
          {wallet.options.length === 0 && <p className="muted" style={{ fontSize: 14 }}>No browser wallet found. Install one that supports custom networks, such as MetaMask.</p>}
          {wallet.options.map((o) => (
            <button
              key={o.id}
              className="button ghost"
              role="menuitem"
              onClick={() =>
                connect(o).then(
                  () => setOpen(false),
                  (e: unknown) => setError(explain(e)),
                )
              }
            >
              {o.icon ? <img src={o.icon} alt="" width={18} height={18} /> : null}
              {o.name}
            </button>
          ))}
          {error && <p className="notice error">{error}</p>}
        </div>
      )}
    </>
  );
}

export function NetworkSwitch() {
  const { network, setNetwork } = useNetwork();
  return (
    <div className="segmented" role="group" aria-label="Network">
      {(Object.keys(NETWORKS) as NetworkKey[]).map((k) => (
        <button key={k} aria-pressed={network.key === k} onClick={() => setNetwork(k)}>
          {k === "mainnet" ? "Mainnet" : "Testnet"}
        </button>
      ))}
    </div>
  );
}

/** One on-chain step: a button that shows progress, the contract's reason on failure, and the transaction on success. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ label: string; hash: Hex } | null>(null);

  async function run(label: string, fn: (progress: (step: string) => void) => Promise<Hex | void>) {
    setBusy(label);
    setError(null);
    setDone(null);
    try {
      const hash = await fn((step) => setBusy(step));
      if (hash) setDone({ label, hash });
      return true;
    } catch (e) {
      setError(explain(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const status = (
    <>
      {busy && <p className="notice">{busy}…</p>}
      {error && <p className="notice error">{error}</p>}
      {done && (
        <p className="notice ok">
          {done.label}: <Explorer hash={done.hash} />
        </p>
      )}
    </>
  );
  return { run, busy, error, status };
}

export function Copy({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy">
      <input className="input mono" readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label="Link" />
      <button
        className="button ghost"
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            },
            () => undefined,
          )
        }
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function NotDeployed() {
  const { network } = useNetwork();
  return (
    <div className="empty">
      Sureword is not deployed on {network.label} yet. Switch networks above, or deploy it with <span className="mono">contracts/script/DeploySureword.s.sol</span>.
    </div>
  );
}

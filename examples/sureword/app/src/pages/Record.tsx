import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { type Address, getAddress, isAddress } from "viem";

import { readRecord, resolveName } from "../lib/chain.js";
import { money } from "../lib/format.js";
import { useRead } from "../lib/store.js";
import { useWallet } from "../lib/wallet.js";
import { Explorer, NotDeployed, useNetwork } from "../ui/kit.js";
import { CommitmentList, commitmentsOf } from "./Home.js";

function Lookup() {
  const { network } = useNetwork();
  const navigate = useNavigate();
  const wallet = useWallet();
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setError(null);
    const q = query.trim();
    if (isAddress(q)) return navigate(`/record/${getAddress(q)}?network=${network.key}`);
    if (/\.qie$/i.test(q)) {
      const resolved = await resolveName(network, q.toLowerCase()).catch(() => null);
      if (resolved) return navigate(`/record/${resolved}?network=${network.key}`);
      return setError(`${q} does not resolve on ${network.label}.`);
    }
    setError("Enter an address or a QIE ID.");
  }

  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <p className="eyebrow">Records</p>
      <h1 style={{ fontSize: 44 }}>Look anyone up before you work for them.</h1>
      <p className="muted">A client's record is written only by the outcomes of their own commitments. No one can add to it, remove from it, or buy a better one.</p>
      <div className="copy">
        <input className="input mono" placeholder="0x… or name.qie" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void go()} aria-label="Address or QIE ID" />
        <button className="button" onClick={() => void go()}>
          Look up
        </button>
      </div>
      {error && <p className="notice error">{error}</p>}
      {wallet.account && (
        <button className="button ghost" style={{ justifySelf: "start" }} onClick={() => navigate(`/record/${wallet.account}?network=${network.key}`)}>
          See my own record
        </button>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="sheet flat figure">
      <span className="eyebrow">{label}</span>
      <span className="value" style={tone ? { color: `var(--${tone})` } : undefined}>
        {value}
      </span>
    </div>
  );
}

export function RecordPage() {
  const { network } = useNetwork();
  const params = useParams();
  const who = params.address && isAddress(params.address) ? (getAddress(params.address) as Address) : null;
  const wallet = useWallet();
  const record = useRead(who && network.deployment ? () => readRecord(network, who) : null, [who, network.key]);
  const list = useRead(who && network.deployment ? () => commitmentsOf(network, who) : null, [who, network.key]);

  if (!network.deployment) return <NotDeployed />;
  if (!who) return <Lookup />;
  const r = record.value;
  const asClient = list.value?.filter((c) => c.role === "client") ?? [];
  const now = BigInt(Math.floor(Date.now() / 1000));

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="stack tight">
        <p className="eyebrow">Public record on {network.label}</p>
        <h1 style={{ fontSize: 36, overflowWrap: "anywhere" }} className="mono">
          {who}
        </h1>
        <p className="muted">
          <Explorer hash={who} kind="address">
            View on the QIE explorer
          </Explorer>
        </p>
      </div>
      {record.error && <p className="notice error">{record.error}</p>}
      <div className="grid-3">
        <Stat label="Commitments opened" value={r ? String(r.opened) : "—"} />
        <Stat label="Kept on time" value={r ? String(r.kept) : "—"} tone="kept" />
        <Stat label="Kept late" value={r ? String(r.keptLate) : "—"} tone="wait" />
        <Stat label="Missed when due" value={r ? String(r.missed) : "—"} tone="miss" />
        <Stat label="Deliveries rejected" value={r ? String(r.rejected) : "—"} />
        <Stat label="Paid through kept commitments" value={r ? money(r.volumeKept) : "—"} />
      </div>
      <p className="muted" style={{ fontSize: 13.5 }}>
        "Missed" means a payment term passed unpaid and someone settled it. It records what the clock saw, not a judgement of
        misconduct. A miss later paid in full also counts as kept late.
      </p>
      <section className="sheet">
        <h3 style={{ marginBottom: 8 }}>As a client</h3>
        {!list.value && <p className="muted">Reading {network.label}…</p>}
        {list.value && asClient.length === 0 && <p className="empty">No commitments as a client yet.</p>}
        {asClient.length > 0 && <CommitmentList items={asClient} now={now} self={wallet.account?.toLowerCase() === who.toLowerCase()} />}
      </section>
    </div>
  );
}

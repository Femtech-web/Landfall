import { Link } from "react-router";
import type { Address, Hex } from "viem";

import { surewordAbi } from "../lib/abi.js";
import { readAccount, readRecord, readState, scanEvents } from "../lib/chain.js";
import { type OnchainState, phaseOf } from "../lib/commitment.js";
import { date, money, short } from "../lib/format.js";
import { loadDraft, useRead } from "../lib/store.js";
import { useWallet } from "../lib/wallet.js";
import { NotDeployed, PhaseChip, Seal, useNetwork } from "../ui/kit.js";

const opened = surewordAbi.find((x) => x.type === "event" && x.name === "Opened")! as Extract<(typeof surewordAbi)[number], { type: "event"; name: "Opened" }>;

export interface Listed {
  id: Hex;
  role: "client" | "freelancer";
  state: OnchainState;
  title: string | null;
}

/** Commitments where `who` is either party, newest first. */
export async function commitmentsOf(network: ReturnType<typeof useNetwork>["network"], who: Address): Promise<Listed[]> {
  const [asClient, asFreelancer] = await Promise.all([scanEvents(network, opened, { promisor: who }), scanEvents(network, opened, { beneficiary: who })]);
  const rows = [...asClient.map((l) => ({ l, role: "client" as const })), ...asFreelancer.map((l) => ({ l, role: "freelancer" as const }))].sort((a, b) =>
    a.l.blockNumber < b.l.blockNumber ? 1 : -1,
  );
  return Promise.all(
    rows.map(async ({ l, role }) => {
      const id = l.args.id as Hex;
      return { id, role, state: (await readState(network, id))!, title: loadDraft(id)?.title ?? null };
    }),
  );
}

/** `self` when the list is the viewer's own; a public record speaks in the third person. */
export function CommitmentList({ items, now, self }: { items: Listed[]; now: bigint; self: boolean }) {
  return (
    <div className="list">
      {items.map((c) => (
        <Link key={`${c.id}:${c.role}`} to={`/c/${c.id}`} className="item">
          <div className="stack tight" style={{ gap: 2 }}>
            <strong>{c.title ?? `Commitment ${short(c.id, 8, 4)}`}</strong>
            <span className="muted" style={{ fontSize: 13.5 }}>
              {c.role === "client" ? (self ? "You promised" : "Promised") : self ? "Promised to you" : "Owed to this address"} · {money(c.state.amount)} · deliver by {date(c.state.deliverBy)}
            </span>
          </div>
          <PhaseChip phase={phaseOf(c.state, now)} />
        </Link>
      ))}
    </div>
  );
}

function Desk({ who }: { who: Address }) {
  const { network } = useNetwork();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const account = useRead(() => readAccount(network, who), [network.key, who], 15_000);
  const record = useRead(() => readRecord(network, who), [network.key, who], 30_000);
  const list = useRead(() => commitmentsOf(network, who), [network.key, who], 30_000);

  return (
    <section className="stack" style={{ gap: 24 }}>
      <div className="spread">
        <h2>Your desk</h2>
        <Link to="/new" className="button seal">
          Draft a commitment
        </Link>
      </div>
      <div className="grid-3">
        <div className="sheet flat figure">
          <span className="eyebrow">Free reserve</span>
          <span className="value">
            {account.value ? money(account.value.reserve) : "—"}
            <span className="unit">{network.token}</span>
          </span>
          <Link to="/reserve" style={{ fontSize: 13.5 }}>
            Add from Base with Landfall →
          </Link>
        </div>
        <div className="sheet flat figure">
          <span className="eyebrow">Backing commitments</span>
          <span className="value">
            {account.value ? money(account.value.allocated) : "—"}
            <span className="unit">{network.token}</span>
          </span>
          <span className="muted" style={{ fontSize: 13.5 }}>
            Locked until each outcome
          </span>
        </div>
        <div className="sheet flat figure">
          <span className="eyebrow">Your record</span>
          <span className="value">
            {record.value ? `${record.value.kept + record.value.keptLate}/${record.value.opened}` : "—"}
            <span className="unit">kept</span>
          </span>
          <Link to={`/record/${who}`} style={{ fontSize: 13.5 }}>
            Public record →
          </Link>
        </div>
      </div>
      <div className="sheet">
        <div className="spread" style={{ marginBottom: 8 }}>
          <h3>Commitments</h3>
          <button className="button ghost small" onClick={list.refresh}>
            Refresh
          </button>
        </div>
        {list.error && <p className="notice error">{list.error}</p>}
        {!list.value && !list.error && <p className="muted">Reading {network.label}…</p>}
        {list.value && list.value.length === 0 && <p className="empty">No commitments yet. Draft one, or open a link a client or freelancer sent you.</p>}
        {list.value && list.value.length > 0 && <CommitmentList items={list.value} now={now} self />}
      </div>
    </section>
  );
}

const OUTCOMES: [string, string, string][] = [
  ["kept", "Kept", "Paid in full before it fell due. The backing returns to the client's reserve."],
  ["wait", "Kept late", "Paid in full after a miss. The record shows both the miss and the payment."],
  ["miss", "Missed", "Unpaid when due. Anyone may settle: the backing goes to the freelancer and the rest stays owed."],
  ["quiet", "Rejected", "The client rejected the delivery inside the review window, with a public reason. No one rules on it."],
  ["quiet", "Lapsed", "The freelancer never marked delivery. Nothing counts against the client."],
  ["quiet", "Cancelled", "Both parties signed to cancel. The backing returns."],
];

export function Home() {
  const { network } = useNetwork();
  const wallet = useWallet();
  return (
    <div className="stack" style={{ gap: 48 }}>
      <section className="hero">
        <div>
          <p className="eyebrow">Backed commercial promises on QIE</p>
          <h1 style={{ marginTop: 14 }}>
            A promise to pay, with <em>money</em> behind it.
          </h1>
          <p className="lede">
            A client and a freelancer sign the same terms. The client backs part of the payment from a reserve that cannot back anything
            else, and the clock settles what happens next. Every outcome goes on a record nobody can edit, including us.
          </p>
          <div className="row" style={{ marginTop: 26 }}>
            <Link to="/new" className="button seal">
              Draft a commitment
            </Link>
            <Link to="/reserve" className="button ghost">
              Fund a reserve from Base
            </Link>
          </div>
        </div>
        <div className="certificate stack" aria-hidden>
          <div className="seal-mark">
            <Seal size={58} />
          </div>
          <p className="eyebrow">Commitment · example</p>
          <h2 style={{ fontSize: 26 }}>Brand identity, three concepts</h2>
          <div className="amount-line">
            <span className="big">1,200.00</span>
            <span className="muted">QUSDC</span>
          </div>
          <dl className="ledger">
            <div>
              <dt>Backed</dt>
              <dd className="mono">600.00 (50%)</dd>
            </div>
            <div>
              <dt>Review window</dt>
              <dd>2 days, then silence is acceptance</dd>
            </div>
            <div>
              <dt>Payment window</dt>
              <dd>5 days, then anyone may settle</dd>
            </div>
          </dl>
        </div>
      </section>

      {!network.deployment ? <NotDeployed /> : wallet.account ? <Desk who={wallet.account} /> : null}

      <section className="stack" style={{ gap: 20 }}>
        <h2>How a commitment runs</h2>
        <div className="steps">
          <div>
            <p className="n">01</p>
            <h3 style={{ margin: "8px 0 6px" }}>Agree</h3>
            <p className="muted">Either party drafts the terms. Both sign the same EIP-712 message. The full terms stay with them; only their hash goes on record.</p>
          </div>
          <div>
            <p className="n">02</p>
            <h3 style={{ margin: "8px 0 6px" }}>Back</h3>
            <p className="muted">Opening it moves the agreed share out of the client's free reserve. Until the outcome, it cannot back anything else.</p>
          </div>
          <div>
            <p className="n">03</p>
            <h3 style={{ margin: "8px 0 6px" }}>Deliver</h3>
            <p className="muted">The freelancer marks delivery with a hash of the work. The client has the review window to reject it, in public.</p>
          </div>
          <div>
            <p className="n">04</p>
            <h3 style={{ margin: "8px 0 6px" }}>Settle</h3>
            <p className="muted">Paid in time: kept. Not paid when due: anyone may settle, the backing goes to the freelancer, and the record shows it.</p>
          </div>
        </div>
      </section>

      <section className="stack" style={{ gap: 20 }}>
        <h2>Six outcomes, all on record</h2>
        <div className="outcomes">
          {OUTCOMES.map(([tone, name, text]) => (
            <div key={name} className="sheet flat stack tight">
              <span className={`chip ${tone}`} style={{ justifySelf: "start" }}>
                {name}
              </span>
              <p className="muted" style={{ fontSize: 14.5 }}>
                {text}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="split">
        <div className="stack">
          <p className="eyebrow">Funded from where the money already is</p>
          <h2>USDC on Base becomes a reserve on QIE, in one signature.</h2>
          <p className="muted">
            A client with USDC on Base does not need a bridge, an exchange or QIE for gas. Sureword embeds Landfall's public widget. The
            client signs once, and QUSDC lands in their QIE wallet with a little QIE for the next step, or the USDC refunds on Base. Then
            one transaction moves it into the reserve.
          </p>
          <p className="muted">
            Sureword uses Landfall the way any QIE application can: one script tag and its events. No private API, no special terms.
          </p>
        </div>
        <div className="sheet stack">
          <p className="eyebrow">Built on QIE</p>
          <dl className="ledger">
            <div>
              <dt>Settlement</dt>
              <dd>QUSDC on QIE; the contract has no owner and no fees</dd>
            </div>
            <div>
              <dt>Identity</dt>
              <dd>A freelancer can be paid through a QIE ID, checked against QIE's own registry when the commitment opens</dd>
            </div>
            <div>
              <dt>Arrival</dt>
              <dd>Landfall, from USDC on Base</dd>
            </div>
            <div>
              <dt>Exposure</dt>
              <dd>Unaudited, so the total it can hold is capped at deployment</dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}

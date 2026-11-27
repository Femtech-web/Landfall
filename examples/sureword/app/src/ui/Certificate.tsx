import type { ReactNode } from "react";
import type { Address, Hex } from "viem";

import { date, duration, money, percent, short } from "../lib/format.js";
import { Seal, useNetwork } from "./kit.js";

export interface CertificateProps {
  title: string;
  amount: bigint;
  backingBps: number;
  deliverBy: bigint;
  rejectWindow: number;
  payWindow: number;
  promisor: Address | null;
  beneficiary: Address | null;
  beneficiaryName?: string;
  terms?: string | null;
  termsHash?: Hex;
  signed?: { promisor?: boolean; beneficiary?: boolean };
  status?: ReactNode;
  id?: Hex;
  closed?: boolean;
}

function Party({ role, who, name, signed }: { role: string; who: Address | null; name?: string | undefined; signed?: boolean | undefined }) {
  return (
    <div className="party">
      <p className="eyebrow">{role}</p>
      {name ? <p style={{ fontWeight: 600, marginTop: 6 }}>{name}</p> : null}
      <p className="who" style={{ marginTop: name ? 2 : 6 }}>{who ?? "to be named"}</p>
      {signed !== undefined && <span className={`signed ${signed ? "yes" : "no"}`}>{signed ? "✓ Signed" : "○ Not signed yet"}</span>}
    </div>
  );
}

/** A commitment as both parties see it before and after it goes on record. */
export function Certificate(p: CertificateProps) {
  const { network } = useNetwork();
  const backing = (p.amount * BigInt(p.backingBps)) / 10_000n;
  return (
    <article className="certificate stack">
      <div className="seal-mark">
        <Seal size={58} />
      </div>
      <div className="stack tight">
        <div className="row">
          <p className="eyebrow">Commitment{p.id ? ` · ${short(p.id, 10, 6)}` : ""}</p>
          {p.status}
        </div>
        <h2>{p.title || "Untitled commitment"}</h2>
      </div>
      <div className="amount-line">
        <span className="big">{money(p.amount)}</span>
        <span className="muted">{network.token} on {network.label}</span>
      </div>
      <div className="parties">
        <Party role="Client promises to pay" who={p.promisor} signed={p.signed?.promisor} />
        <span aria-hidden className="muted" style={{ fontSize: 22 }}>→</span>
        <Party role="Freelancer delivers" who={p.beneficiary} name={p.beneficiaryName || undefined} signed={p.signed?.beneficiary} />
      </div>
      <dl className="ledger">
        <div>
          <dt>Backed from reserve</dt>
          <dd>
            <span className="mono">{money(backing)}</span> <span className="muted">({percent(p.backingBps)}{p.closed ? ", settled at the outcome" : ", locked until the outcome"})</span>
          </dd>
        </div>
        <div>
          <dt>Deliver by</dt>
          <dd>{date(p.deliverBy)}</dd>
        </div>
        <div>
          <dt>Review window</dt>
          <dd>{duration(p.rejectWindow)} after delivery to reject, with a public reason. Silence is acceptance.</dd>
        </div>
        <div>
          <dt>Payment window</dt>
          <dd>{duration(p.payWindow)} after the review window. Unpaid after that, anyone may settle it.</dd>
        </div>
        {p.termsHash && (
          <div>
            <dt>Terms hash</dt>
            <dd className="mono">{short(p.termsHash, 14, 10)}</dd>
          </div>
        )}
      </dl>
      {p.terms !== undefined && (
        <div className="stack tight">
          <p className="eyebrow">Terms</p>
          {p.terms ? <p className="terms">{p.terms}</p> : <p className="muted">The full terms stay with the two parties. Only their hash is on record.</p>}
        </div>
      )}
    </article>
  );
}

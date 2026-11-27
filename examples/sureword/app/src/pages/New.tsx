import { useMemo, useState } from "react";
import { Link } from "react-router";
import { type Address, getAddress, isAddress } from "viem";

import { resolveName } from "../lib/chain.js";
import { type Commitment, type Draft, commitmentId, commitmentTypedData, encodeDraft, hashText } from "../lib/commitment.js";
import { parseMoney } from "../lib/format.js";
import { saveDraft } from "../lib/store.js";
import { useWallet, walletFor } from "../lib/wallet.js";
import { Certificate } from "../ui/Certificate.js";
import { Copy, NotDeployed, useAction, useNetwork } from "../ui/kit.js";

const UNITS = { minutes: 60, hours: 3_600, days: 86_400 } as const;
type Unit = keyof typeof UNITS;

function Window({ label, hint, value, unit, onValue, onUnit }: { label: string; hint: string; value: string; unit: Unit; onValue: (v: string) => void; onUnit: (u: Unit) => void }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <input className="input mono" inputMode="numeric" value={value} onChange={(e) => onValue(e.target.value)} aria-label={`${label} length`} />
        <select className="input" value={unit} onChange={(e) => onUnit(e.target.value as Unit)} aria-label={`${label} unit`} style={{ maxWidth: 120 }}>
          {Object.keys(UNITS).map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <span className="hint">{hint}</span>
    </div>
  );
}

const localInput = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const randomSalt = () => BigInt(`0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")}`);

export function NewCommitment() {
  const { network } = useNetwork();
  const wallet = useWallet();
  const action = useAction();

  const [role, setRole] = useState<"client" | "freelancer">("client");
  const [counterparty, setCounterparty] = useState("");
  const [myName, setMyName] = useState("");
  const [amount, setAmount] = useState("1.00");
  const [backingBps, setBackingBps] = useState(5_000);
  const [deliverBy, setDeliverBy] = useState(localInput(Math.floor(Date.now() / 1000) + 3 * 86_400));
  const [reject, setReject] = useState({ value: "1", unit: "days" as Unit });
  const [pay, setPay] = useState({ value: "2", unit: "days" as Unit });
  const [title, setTitle] = useState("");
  const [terms, setTerms] = useState("");
  const [link, setLink] = useState<string | null>(null);

  const parsed = parseMoney(amount);
  const deliverSeconds = BigInt(Math.floor(new Date(deliverBy).getTime() / 1000));
  const windowSeconds = (w: { value: string; unit: Unit }) => (/^\d+$/.test(w.value) ? Number(w.value) * UNITS[w.unit] : NaN);
  const counterpartyIsName = /\.qie$/i.test(counterparty.trim());
  const counterpartyAddress = isAddress(counterparty.trim()) ? getAddress(counterparty.trim()) : null;
  const me = wallet.account;

  const preview = useMemo(
    () => ({
      promisor: role === "client" ? me : counterpartyAddress,
      beneficiary: role === "client" ? counterpartyAddress : me,
      beneficiaryName: role === "client" ? (counterpartyIsName ? counterparty.trim().toLowerCase() : "") : myName.trim().toLowerCase(),
    }),
    [role, me, counterpartyAddress, counterpartyIsName, counterparty, myName],
  );

  const problems = [
    !me && "Connect your wallet: it signs the draft.",
    !counterpartyAddress && !counterpartyIsName && "Name the other party by address or QIE ID.",
    (parsed === null || parsed === 0n) && "Enter an amount.",
    deliverSeconds <= BigInt(Math.floor(Date.now() / 1000)) + 60n && "The delivery date must be in the future.",
    !Number.isFinite(windowSeconds(reject)) && "The review window must be a whole number.",
    !Number.isFinite(windowSeconds(pay)) && "The payment window must be a whole number.",
    terms.trim().length < 10 && "Write the terms both of you are agreeing to.",
  ].filter(Boolean) as string[];

  if (!network.deployment) return <NotDeployed />;
  const deployment = network.deployment;

  async function sign() {
    await action.run("Signing the draft", async (progress) => {
      let other: Address | null = counterpartyAddress;
      if (counterpartyIsName) {
        progress(`Looking up ${counterparty.trim()} in QIE's registry`);
        other = await resolveName(network, counterparty.trim().toLowerCase());
        if (!other) throw new Error(`${counterparty.trim()} does not resolve to an address on ${network.label}.`);
      }
      if (role === "freelancer" && myName.trim()) {
        const mine = await resolveName(network, myName.trim().toLowerCase());
        if (mine?.toLowerCase() !== me!.toLowerCase()) throw new Error(`${myName.trim()} does not point to your address, so it cannot carry your payment.`);
      }
      const c: Commitment = {
        promisor: role === "client" ? me! : other!,
        beneficiary: role === "client" ? other! : me!,
        beneficiaryName: preview.beneficiaryName,
        amount: parsed!,
        backingBps,
        deliverBy: deliverSeconds,
        rejectWindow: windowSeconds(reject),
        payWindow: windowSeconds(pay),
        termsHash: hashText(terms),
        salt: randomSalt(),
      };
      progress("Waiting for your signature");
      const client = await walletFor(network);
      const signature = await client.signTypedData({ account: client.account!, ...commitmentTypedData(network.chain.id, deployment.sureword, c) });
      const draft: Draft = {
        v: 1,
        network: network.key,
        sureword: deployment.sureword,
        title: title.trim(),
        terms,
        commitment: c,
        signatures: role === "client" ? { promisor: signature } : { beneficiary: signature },
      };
      saveDraft(commitmentId(network.chain.id, deployment.sureword, c), draft);
      setLink(`${location.origin}/review?network=${network.key}#${encodeDraft(draft)}`);
    });
  }

  if (link) {
    return (
      <div className="split">
        <div className="stack">
          <p className="eyebrow">Signed by you</p>
          <h1 style={{ fontSize: 44 }}>Send this link to the other party.</h1>
          <p className="muted">
            It carries the full terms and your signature, in the part of the address browsers never send to a server. When they sign,
            either of you can put it on record.
          </p>
          <Copy value={link} />
          <div className="row">
            <a className="button" href={link}>
              Open the review page
            </a>
            <button className="button ghost" onClick={() => setLink(null)}>
              Draft another
            </button>
          </div>
        </div>
        <Certificate
          title={title}
          amount={parsed ?? 0n}
          backingBps={backingBps}
          deliverBy={deliverSeconds}
          rejectWindow={windowSeconds(reject)}
          payWindow={windowSeconds(pay)}
          promisor={preview.promisor}
          beneficiary={preview.beneficiary}
          beneficiaryName={preview.beneficiaryName}
          terms={terms}
          signed={{ promisor: role === "client", beneficiary: role === "freelancer" }}
        />
      </div>
    );
  }

  return (
    <div className="split">
      <div className="stack" style={{ gap: 22 }}>
        <div className="stack tight">
          <p className="eyebrow">New commitment</p>
          <h1 style={{ fontSize: 44 }}>Write it down once, sign it twice.</h1>
        </div>
        <div className="field">
          <label>I am</label>
          <div className="segmented" role="group" aria-label="Your role">
            <button aria-pressed={role === "client"} onClick={() => setRole("client")}>
              The client, promising to pay
            </button>
            <button aria-pressed={role === "freelancer"} onClick={() => setRole("freelancer")}>
              The freelancer, delivering
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="other">{role === "client" ? "Freelancer" : "Client"}</label>
          <input id="other" className="input mono" placeholder="0x… or name.qie" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
          <span className="hint">
            {role === "client"
              ? "A QIE ID binds the payment to that name: opening fails if it no longer points to the same address."
              : "Their QIE address or QIE ID."}
          </span>
        </div>
        {role === "freelancer" && (
          <div className="field">
            <label htmlFor="mine">Your QIE ID (optional)</label>
            <input id="mine" className="input mono" placeholder="you.qie" value={myName} onChange={(e) => setMyName(e.target.value)} />
          </div>
        )}
        <div className="grid-2">
          <div className="field">
            <label htmlFor="amount">Amount ({network.token})</label>
            <input id="amount" className="input mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="deliver">Deliver by</label>
            <input id="deliver" className="input" type="datetime-local" value={deliverBy} onChange={(e) => setDeliverBy(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="backing">Backed from the client's reserve: {(backingBps / 100).toFixed(0)}%</label>
          <input id="backing" type="range" min={0} max={10_000} step={500} value={backingBps} onChange={(e) => setBackingBps(Number(e.target.value))} />
          <span className="hint">If the payment is missed, this share goes to the freelancer automatically. 100% makes the freelancer whole.</span>
        </div>
        <div className="grid-2">
          <Window label="Review window" hint="After delivery, to reject in public." value={reject.value} unit={reject.unit} onValue={(v) => setReject({ ...reject, value: v })} onUnit={(u) => setReject({ ...reject, unit: u })} />
          <Window label="Payment window" hint="After review, to pay before anyone may settle." value={pay.value} unit={pay.unit} onValue={(v) => setPay({ ...pay, value: v })} onUnit={(u) => setPay({ ...pay, unit: u })} />
        </div>
        <div className="field">
          <label htmlFor="title">Title</label>
          <input id="title" className="input" placeholder="Landing page, two revisions" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="terms">Terms</label>
          <textarea id="terms" className="input" placeholder="Scope, deliverables, what counts as done." value={terms} onChange={(e) => setTerms(e.target.value)} />
          <span className="hint">Only the hash goes on record. Keep the text: it is how either of you proves what was agreed.</span>
        </div>
        {problems.length > 0 && wallet.account && <p className="notice">{problems[0]}</p>}
        <div className="row">
          <button className="button seal" disabled={problems.length > 0 || !!action.busy} onClick={sign}>
            Sign and get the link
          </button>
          {!wallet.account && <span className="muted">Connect a wallet to sign.</span>}
        </div>
        {action.status}
        <p className="muted" style={{ fontSize: 13.5 }}>
          Signing costs nothing. The commitment goes on record when the second party signs and either of you submits it. A client
          needs the backing in their <Link to="/reserve">reserve</Link> by then.
        </p>
      </div>
      <div style={{ position: "sticky", top: 88 }}>
        <Certificate
          title={title}
          amount={parsed ?? 0n}
          backingBps={backingBps}
          deliverBy={deliverSeconds > 0n ? deliverSeconds : 0n}
          rejectWindow={Number.isFinite(windowSeconds(reject)) ? windowSeconds(reject) : 0}
          payWindow={Number.isFinite(windowSeconds(pay)) ? windowSeconds(pay) : 0}
          promisor={preview.promisor}
          beneficiary={preview.beneficiary}
          beneficiaryName={preview.beneficiaryName}
          termsHash={terms ? hashText(terms) : undefined}
        />
      </div>
    </div>
  );
}

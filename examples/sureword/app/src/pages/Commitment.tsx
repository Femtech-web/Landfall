import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { type Hex, isHex, recoverTypedDataAddress } from "viem";

import { surewordAbi } from "../lib/abi.js";
import { type HistoryEntry, ensureAllowance, historyOf, readAccount, readState, send, surewordOf } from "../lib/chain.js";
import { type OnchainState, type Phase, cancelTypedData, commitmentId, hashText, phaseOf } from "../lib/commitment.js";
import { date, duration, money, qie } from "../lib/format.js";
import { loadDraft, useRead } from "../lib/store.js";
import { useWallet, walletFor } from "../lib/wallet.js";
import { Certificate } from "../ui/Certificate.js";
import { Copy, Explorer, PhaseChip, useAction, useNetwork } from "../ui/kit.js";
import { LandfallArrive } from "../ui/Landfall.js";

const EVENT_TEXT: Record<string, (a: Record<string, unknown>, s: OnchainState) => string> = {
  Opened: (a) => `Opened, with ${money(a.backing as bigint)} of backing locked`,
  Delivered: () => "Delivery marked by the freelancer",
  Rejected: () => "Delivery rejected by the client, with a public reason",
  Paid: (a) => `Paid ${money(a.amount as bigint)} (${money(a.totalPaid as bigint)} in total)`,
  Missed: (a) => `Settled as missed: ${money(a.backingPaid as bigint)} of backing to the freelancer, ${money(a.stillOwed as bigint)} still owed`,
  Kept: (a) => ((a.late as boolean) ? "Kept late: paid in full after the miss" : "Kept: paid in full"),
  Lapsed: () => "Lapsed: delivery was never marked",
  Cancelled: () => "Cancelled by both parties",
};

function Timeline({ history, state, phase, now }: { history: HistoryEntry[]; state: OnchainState; phase: Phase; now: number }) {
  const next: [string, bigint] | null =
    phase.kind === "open"
      ? [phase.lapsable ? "Delivery date passed: anyone may close it as lapsed" : "Delivery due", state.deliverBy]
      : phase.kind === "review"
        ? ["Review window closes; silence is acceptance", phase.rejectUntil]
        : phase.kind === "payment"
          ? ["Payment due; after this anyone may settle", phase.dueAt]
          : phase.kind === "overdue"
            ? ["Overdue since; anyone may settle now", phase.dueAt]
            : null;
  return (
    <ol className="timeline">
      {history.map((h) => (
        <li key={`${h.tx}:${h.name}`} className={h.name === "Missed" ? "bad" : "done"}>
          <span className="mark" />
          <div>
            <p>{EVENT_TEXT[h.name]?.(h.args, state) ?? h.name}</p>
            <p className="when">
              {date(h.at)} · <Explorer hash={h.tx} />
            </p>
            {(h.name === "Delivered" || h.name === "Rejected") && (
              <p className="when">
                {h.name === "Delivered" ? "Deliverable" : "Reason"} hash {String(h.args.deliverableHash ?? h.args.reasonHash).slice(0, 18)}…
              </p>
            )}
          </div>
        </li>
      ))}
      {next && (
        <li className="now">
          <span className="mark" />
          <div>
            <p>{next[0]}</p>
            <p className="when">
              {date(next[1])} · {Number(next[1]) > now ? `in ${duration(Number(next[1]) - now)}` : `${duration(now - Number(next[1]))} ago`}
            </p>
          </div>
        </li>
      )}
    </ol>
  );
}

function PayPanel({ id, state, onDone }: { id: Hex; state: OnchainState; onDone: () => void }) {
  const { network } = useNetwork();
  const wallet = useWallet();
  const action = useAction();
  const owed = state.amount - state.paid;
  const account = useRead(wallet.account ? () => readAccount(network, wallet.account!) : null, [network.key, wallet.account], 10_000);
  const [showLandfall, setShowLandfall] = useState(false);
  const balance = account.value?.token ?? 0n;
  const payable = balance < owed ? balance : owed;
  const shortfall = owed > balance ? owed - balance : 0n;
  // Landfall's fee comes out of the USDC sent, so ask for a little more than the shortfall; its widget shows the exact amount that lands.
  const suggested = ((Number(shortfall) / 1e6) * 1.02 + 0.06).toFixed(2);

  async function pay() {
    await action.run(`Paid ${money(payable)}`, async (progress) => {
      const client = await walletFor(network);
      progress("Approving the payment");
      await ensureAllowance(network, client, payable);
      progress("Paying");
      const hash = await send(network, client, { address: surewordOf(network), abi: surewordAbi, functionName: "pay", args: [id, payable] });
      onDone();
      account.refresh();
      return hash;
    });
  }

  return (
    <div className="stack">
      <div className="spread">
        <h3>Pay {money(owed)} {network.token}</h3>
        <span className="muted" style={{ fontSize: 13.5 }}>
          Anyone may pay; it goes straight to the freelancer.
        </span>
      </div>
      {wallet.account && account.value && (
        <p className="muted" style={{ fontSize: 14 }}>
          Your wallet on QIE: <span className="mono">{money(account.value.token)}</span> {network.token}, <span className="mono">{qie(account.value.qie)}</span> QIE for gas.
        </p>
      )}
      <div className="row">
        <button className="button seal" onClick={pay} disabled={!wallet.account || payable === 0n || !!action.busy}>
          {payable < owed && payable > 0n ? `Pay ${money(payable)} now` : `Pay ${money(owed)}`}
        </button>
        {shortfall > 0n && wallet.account && (
          <button className="button ghost" onClick={() => setShowLandfall((s) => !s)}>
            {showLandfall ? "Hide Landfall" : `Bring ${money(shortfall)} from Base`}
          </button>
        )}
      </div>
      {action.status}
      {showLandfall && wallet.account && (
        <div className="stack tight">
          <p className="muted" style={{ fontSize: 14 }}>
            Sign once with your Base wallet. QUSDC and a little QIE land in this wallet on QIE, then pay from here.
          </p>
          <LandfallArrive network={network.key} to={wallet.account} amount={suggested} onStatus={(s) => s.phase === "landed" && account.refresh()} />
        </div>
      )}
    </div>
  );
}

function NoteAction(props: { title: string; placeholder: string; button: string; run: (hash: Hex) => Promise<Hex>; onDone: () => void; tone?: "seal" | "ghost" }) {
  const [text, setText] = useState("");
  const action = useAction();
  return (
    <div className="stack tight">
      <h3>{props.title}</h3>
      <textarea className="input" placeholder={props.placeholder} value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 90 }} />
      <span className="muted" style={{ fontSize: 12.5 }}>
        Only the hash goes on record: {text ? <span className="mono">{hashText(text).slice(0, 18)}…</span> : "write something first"}. Keep the text.
      </span>
      <div className="row">
        <button className={`button ${props.tone ?? "seal"}`} disabled={!text.trim() || !!action.busy} onClick={() => action.run(props.button, () => props.run(hashText(text)).finally(props.onDone))}>
          {props.button}
        </button>
      </div>
      {action.status}
    </div>
  );
}

function SimpleAction({ title, text, button, run, onDone }: { title: string; text: string; button: string; run: () => Promise<Hex>; onDone: () => void }) {
  const action = useAction();
  return (
    <div className="stack tight">
      <h3>{title}</h3>
      <p className="muted" style={{ fontSize: 14.5 }}>
        {text}
      </p>
      <div className="row">
        <button className="button" disabled={!!action.busy} onClick={() => action.run(button, () => run().finally(onDone))}>
          {button}
        </button>
      </div>
      {action.status}
    </div>
  );
}

function CancelPanel({ id, state, onDone }: { id: Hex; state: OnchainState; onDone: () => void }) {
  const { network } = useNetwork();
  const wallet = useWallet();
  const location = useLocation();
  const navigate = useNavigate();
  const action = useAction();
  const sureword = surewordOf(network);
  const offered = useMemo(() => {
    const m = /cancel=(0x[0-9a-fA-F]+)/.exec(location.hash);
    return m && isHex(m[1]) ? (m[1] as Hex) : null;
  }, [location.hash]);
  const signer = useRead(offered ? () => recoverTypedDataAddress({ ...cancelTypedData(network.chain.id, sureword, id), signature: offered }) : null, [offered]);
  const me = wallet.account?.toLowerCase();
  const fromOther = signer.value && signer.value.toLowerCase() !== me && [state.promisor, state.beneficiary].some((p) => p.toLowerCase() === signer.value!.toLowerCase());
  const [link, setLink] = useState<string | null>(null);

  async function sign() {
    await action.run("Cancellation", async (progress) => {
      const client = await walletFor(network);
      progress("Waiting for your signature");
      const mine = await client.signTypedData({ account: client.account!, ...cancelTypedData(network.chain.id, sureword, id) });
      if (!fromOther) {
        setLink(`${window.location.origin}/c/${id}?network=${network.key}#cancel=${mine}`);
        return;
      }
      const isPromisor = me === state.promisor.toLowerCase();
      progress("Cancelling on QIE");
      const hash = await send(network, client, {
        address: sureword,
        abi: surewordAbi,
        functionName: "cancel",
        args: [id, isPromisor ? mine : offered!, isPromisor ? offered! : mine],
      });
      navigate(`/c/${id}?network=${network.key}`, { replace: true });
      onDone();
      return hash;
    });
  }

  return (
    <div className="stack tight">
      <h3>Cancel by agreement</h3>
      <p className="muted" style={{ fontSize: 14.5 }}>
        {fromOther
          ? "The other party has signed a cancellation. Sign too and it ends here: the backing returns, nothing is recorded as kept or missed."
          : "Both parties must sign. You sign first and send the other party a link."}
      </p>
      {link ? (
        <Copy value={link} />
      ) : (
        <div className="row">
          <button className="button ghost" disabled={!!action.busy} onClick={sign}>
            {fromOther ? "Sign and cancel" : "Propose cancellation"}
          </button>
        </div>
      )}
      {action.status}
    </div>
  );
}

export function CommitmentPage() {
  const params = useParams();
  const { network } = useNetwork();
  const wallet = useWallet();
  const id = (isHex(params.id) && params.id.length === 66 ? params.id : null) as Hex | null;
  const state = useRead(id && network.deployment ? () => readState(network, id) : null, [id, network.key], 8_000);
  const history = useRead(id && network.deployment ? () => historyOf(network, id) : null, [id, network.key, state.value?.status, state.value?.paid], 15_000);
  const draft = id ? loadDraft(id) : null;
  const draftMatches = !!(draft && id && network.deployment && commitmentId(network.chain.id, network.deployment.sureword, draft.commitment) === id);

  if (!id) return <p className="notice error">That is not a commitment id.</p>;
  if (!network.deployment) return <p className="notice">Sureword is not deployed on {network.label}.</p>;
  if (state.error) return <p className="notice error">{state.error}</p>;
  if (!state.loaded) return <p className="muted">Reading {network.label}…</p>;
  const s = state.value;
  if (!s) return <p className="empty">No commitment with this id on {network.label}.</p>;

  const now = Math.floor(Date.now() / 1000);
  const phase = phaseOf(s, BigInt(now));
  const me = wallet.account?.toLowerCase();
  const isPromisor = me === s.promisor.toLowerCase();
  const isBeneficiary = me === s.beneficiary.toLowerCase();
  const refresh = () => {
    state.refresh();
    history.refresh();
  };
  const call = (functionName: "markDelivered" | "reject" | "settle" | "lapse", args: readonly unknown[]) => async () =>
    send(network, await walletFor(network), { address: surewordOf(network), abi: surewordAbi, functionName, args });

  const openedBacking = history.value?.find((h) => h.name === "Opened")?.args.backing as bigint | undefined;
  const backingBps = draftMatches ? draft!.commitment.backingBps : openedBacking !== undefined ? Number((openedBacking * 10_000n) / s.amount) : 0;
  const canPay = s.status === "Open" || s.status === "Delivered" || s.status === "Missed";
  const owed = s.amount - s.paid;

  return (
    <div className="split">
      <div className="stack" style={{ gap: 24 }}>
        <div className="stack tight">
          <div className="row">
            <PhaseChip phase={phase} />
            <span className="muted" style={{ fontSize: 14 }}>
              {isPromisor ? "You are the client" : isBeneficiary ? "You are the freelancer" : "You are viewing as a third party"}
            </span>
          </div>
          <h1 style={{ fontSize: 40 }}>{draftMatches ? draft!.title || "Commitment" : "Commitment"}</h1>
          <p className="muted">
            {money(s.paid)} of {money(s.amount)} {network.token} paid · backing held {money(s.backing)} · <Link to={`/record/${s.promisor}`}>client's record</Link>
          </p>
        </div>

        <div className="sheet stack" style={{ gap: 26 }}>
          {phase.kind === "final" && <p className="muted">This commitment is closed. Its outcome is permanent and counts in the client's public record.</p>}
          {phase.kind === "open" && !phase.lapsable && isBeneficiary && (
            <NoteAction title="Mark delivered" placeholder="What you delivered: links, file names, version." button="Mark delivered" run={(h) => call("markDelivered", [id, h])()} onDone={refresh} />
          )}
          {phase.kind === "review" && isPromisor && (
            <NoteAction
              title="Reject the delivery"
              placeholder="Why it does not meet the terms. This is public and permanent."
              button="Reject delivery"
              tone="ghost"
              run={(h) => call("reject", [id, h])()}
              onDone={refresh}
            />
          )}
          {phase.kind === "overdue" && (
            <SimpleAction
              title="Settle as missed"
              text={`Payment was due ${date(phase.dueAt)}. Settling sends ${money(s.backing < owed ? s.backing : owed)} of backing to the freelancer and records a missed term. Anyone may do it.`}
              button="Settle now"
              run={call("settle", [id])}
              onDone={refresh}
            />
          )}
          {phase.kind === "open" && phase.lapsable && (
            <SimpleAction
              title="Close as lapsed"
              text="Delivery was never marked before the date. Closing returns the backing to the client and records nothing against them. Anyone may do it."
              button="Close as lapsed"
              run={call("lapse", [id])}
              onDone={refresh}
            />
          )}
          {canPay && owed > 0n && !isBeneficiary && <PayPanel id={id} state={s} onDone={refresh} />}
          {canPay && owed > 0n && isBeneficiary && (
            <p className="muted">
              {money(owed)} {network.token} is owed to you. The client, or anyone on their behalf, pays it here; it arrives in your wallet directly.
            </p>
          )}
          {(s.status === "Open" || s.status === "Delivered") && (isPromisor || isBeneficiary) && <CancelPanel id={id} state={s} onDone={refresh} />}
        </div>

        <div className="stack tight">
          <h3>History</h3>
          {history.value ? <Timeline history={history.value} state={s} phase={phase} now={now} /> : <p className="muted">Reading events…</p>}
        </div>
      </div>
      <div className="stack">
        <Certificate
          id={id}
          title={draftMatches ? draft!.title : ""}
          amount={s.amount}
          backingBps={backingBps}
          deliverBy={s.deliverBy}
          rejectWindow={s.rejectWindow}
          payWindow={s.payWindow}
          promisor={s.promisor}
          beneficiary={s.beneficiary}
          beneficiaryName={draftMatches ? draft!.commitment.beneficiaryName : undefined}
          terms={draftMatches ? draft!.terms : null}
          termsHash={draftMatches ? draft!.commitment.termsHash : undefined}
          status={<PhaseChip phase={phase} />}
          closed={phase.kind === "final" || phase.kind === "missed"}
        />
        {draftMatches && <p className="notice ok">The terms shown were checked against this commitment's on-chain id.</p>}
      </div>
    </div>
  );
}

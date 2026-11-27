import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { Hex } from "viem";

import { surewordAbi } from "../lib/abi.js";
import { readAccount, readState, send } from "../lib/chain.js";
import { type Draft, commitmentId, commitmentTypedData, decodeDraft, encodeDraft, signerOf } from "../lib/commitment.js";
import { NETWORKS } from "../lib/config.js";
import { money } from "../lib/format.js";
import { saveDraft, useRead } from "../lib/store.js";
import { useWallet, walletFor } from "../lib/wallet.js";
import { Certificate } from "../ui/Certificate.js";
import { Copy, useAction, useNetwork } from "../ui/kit.js";

export function Review() {
  const location = useLocation();
  const navigate = useNavigate();
  const { network, setNetwork } = useNetwork();
  const wallet = useWallet();
  const action = useAction();

  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    try {
      setDraft(decodeDraft(location.hash.slice(1)));
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "This link could not be read.");
    }
  }, [location.hash]);

  useEffect(() => {
    if (draft && draft.network !== network.key) setNetwork(draft.network);
  }, [draft, network.key, setNetwork]);

  const net = draft ? NETWORKS[draft.network] : network;
  const id = useMemo(() => (draft ? commitmentId(net.chain.id, draft.sureword, draft.commitment) : null), [draft, net]);

  // A signature counts only if it recovers to the party it claims to be from.
  const verified = useRead(
    draft
      ? async () => {
          const check = async (sig: Hex | undefined, party: string) =>
            !!sig && (await signerOf(net.chain.id, draft.sureword, draft.commitment, sig)).toLowerCase() === party.toLowerCase();
          return {
            promisor: await check(draft.signatures.promisor, draft.commitment.promisor),
            beneficiary: await check(draft.signatures.beneficiary, draft.commitment.beneficiary),
          };
        }
      : null,
    [draft],
  );
  const onchain = useRead(id ? () => readState(net, id) : null, [id], 10_000);
  const reserve = useRead(draft && net.deployment ? () => readAccount(net, draft.commitment.promisor) : null, [draft, net.key], 15_000);

  useEffect(() => {
    if (draft && id) saveDraft(id, draft);
  }, [draft, id]);

  if (problem) return <p className="notice error">{problem}</p>;
  if (!draft || !id) return <p className="muted">Reading the link…</p>;
  if (net.deployment && net.deployment.sureword.toLowerCase() !== draft.sureword.toLowerCase()) {
    return <p className="notice error">This draft names a different Sureword contract than the one deployed on {net.label}. Do not sign it here.</p>;
  }

  const c = draft.commitment;
  const me = wallet.account?.toLowerCase();
  const myRole = me === c.promisor.toLowerCase() ? "promisor" : me === c.beneficiary.toLowerCase() ? "beneficiary" : null;
  const signed = verified.value ?? { promisor: false, beneficiary: false };
  const bothSigned = signed.promisor && signed.beneficiary;
  const backing = (c.amount * BigInt(c.backingBps)) / 10_000n;
  const short = reserve.value ? backing > reserve.value.reserve : false;
  const link = `${window.location.origin}/review?network=${draft.network}#${encodeDraft(draft)}`;

  async function sign() {
    await action.run("Signing", async (progress) => {
      progress("Waiting for your signature");
      const client = await walletFor(net);
      const signature = await client.signTypedData({ account: client.account!, ...commitmentTypedData(net.chain.id, draft!.sureword, c) });
      const next = { ...draft!, signatures: { ...draft!.signatures, [myRole!]: signature } };
      navigate(`/review?network=${draft!.network}#${encodeDraft(next)}`, { replace: true });
    });
  }

  async function open() {
    await action.run("Put on record", async (progress) => {
      progress("Opening the commitment on QIE");
      const client = await walletFor(net);
      const hash = await send(net, client, {
        address: draft!.sureword,
        abi: surewordAbi,
        functionName: "open",
        args: [c, draft!.signatures.promisor!, draft!.signatures.beneficiary!],
      });
      navigate(`/c/${id}?network=${draft!.network}`);
      return hash;
    });
  }

  return (
    <div className="split">
      <div className="stack" style={{ gap: 20 }}>
        <div className="stack tight">
          <p className="eyebrow">Review</p>
          <h1 style={{ fontSize: 44 }}>{onchain.value ? "This commitment is on record." : bothSigned ? "Both have signed." : "Read it, then sign."}</h1>
        </div>
        {onchain.value ? (
          <Link className="button" to={`/c/${id}?network=${draft.network}`}>
            Open the commitment
          </Link>
        ) : (
          <>
            <ul className="stack tight" style={{ margin: 0, paddingLeft: 18 }}>
              <li>The terms in this link match the hash both signatures cover.</li>
              <li>Each signature is checked against the address it claims, here in your browser.</li>
              <li>
                Opening it moves {money(backing)} {net.token} of the client's reserve into backing.
              </li>
            </ul>
            {!wallet.account && <p className="notice">Connect the wallet named in this commitment to sign it.</p>}
            {wallet.account && !myRole && !bothSigned && <p className="notice">Your wallet is not a party to this commitment. Either party can still put it on record once both have signed.</p>}
            {myRole && !signed[myRole] && (
              <button className="button seal" onClick={sign} disabled={!!action.busy}>
                Sign as the {myRole === "promisor" ? "client" : "freelancer"}
              </button>
            )}
            {myRole && signed[myRole] && !bothSigned && (
              <div className="stack tight">
                <p>You have signed. Send the link back to the other party:</p>
                <Copy value={link} />
              </div>
            )}
            {bothSigned && (
              <div className="stack tight">
                {short && (
                  <p className="notice">
                    The client's free reserve is {money(reserve.value!.reserve)} {net.token}, short of the {money(backing)} backing.{" "}
                    {myRole === "promisor" ? <Link to="/reserve">Add to your reserve</Link> : "Opening will fail until the client adds to it."}
                  </p>
                )}
                <button className="button seal" onClick={open} disabled={!!action.busy || short || !wallet.account}>
                  Put it on record
                </button>
                <p className="muted" style={{ fontSize: 13.5 }}>
                  Anyone holding this link can submit it; the signatures are what bind the parties. It costs a little QIE gas.
                </p>
              </div>
            )}
          </>
        )}
        {action.status}
      </div>
      <Certificate
        id={id}
        title={draft.title}
        amount={c.amount}
        backingBps={c.backingBps}
        deliverBy={c.deliverBy}
        rejectWindow={c.rejectWindow}
        payWindow={c.payWindow}
        promisor={c.promisor}
        beneficiary={c.beneficiary}
        beneficiaryName={c.beneficiaryName}
        terms={draft.terms}
        termsHash={c.termsHash}
        signed={signed}
      />
    </div>
  );
}

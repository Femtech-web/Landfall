import { useState } from "react";

import { surewordAbi } from "../lib/abi.js";
import { ensureAllowance, readAccount, reader, send, surewordOf } from "../lib/chain.js";
import { money, parseMoney, qie } from "../lib/format.js";
import { useRead } from "../lib/store.js";
import { useWallet, walletFor } from "../lib/wallet.js";
import { NotDeployed, useAction, useNetwork } from "../ui/kit.js";
import { type LandfallStatus, LandfallArrive } from "../ui/Landfall.js";

export function ReservePage() {
  const { network } = useNetwork();
  const wallet = useWallet();
  const who = wallet.account;
  const account = useRead(who && network.deployment ? () => readAccount(network, who) : null, [network.key, who], 10_000);
  const holdings = useRead(
    network.deployment
      ? async () => {
          const client = reader(network);
          const [held, cap] = await Promise.all([
            client.readContract({ address: surewordOf(network), abi: surewordAbi, functionName: "totalHeld" }),
            client.readContract({ address: surewordOf(network), abi: surewordAbi, functionName: "maxHeld" }),
          ]);
          return { held, cap };
        }
      : null,
    [network.key],
    30_000,
  );
  const [bring, setBring] = useState("1.00");
  const [deposit, setDeposit] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [landfall, setLandfall] = useState<LandfallStatus | null>(null);
  const depositAction = useAction();
  const withdrawAction = useAction();

  if (!network.deployment) return <NotDeployed />;
  const a = account.value;
  const depositValue = parseMoney(deposit || (a ? (Number(a.token) / 1e6).toFixed(6) : ""));
  const withdrawValue = parseMoney(withdrawAmount);

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div className="stack tight">
        <p className="eyebrow">Reserve</p>
        <h1 style={{ fontSize: 44 }}>Money that stands behind your word.</h1>
        <p className="muted" style={{ maxWidth: 680 }}>
          Opening a commitment moves its backing out of your free reserve. While a commitment is live, that share cannot be withdrawn
          or pledged again. Free reserve is yours to withdraw at any time.
        </p>
      </div>

      {!who ? (
        <p className="notice">Connect a wallet to see and fund your reserve.</p>
      ) : (
        <>
          <div className="grid-3">
            <div className="sheet flat figure">
              <span className="eyebrow">Free reserve</span>
              <span className="value">
                {a ? money(a.reserve) : "—"}
                <span className="unit">{network.token}</span>
              </span>
            </div>
            <div className="sheet flat figure">
              <span className="eyebrow">Backing live commitments</span>
              <span className="value">
                {a ? money(a.allocated) : "—"}
                <span className="unit">{network.token}</span>
              </span>
            </div>
            <div className="sheet flat figure">
              <span className="eyebrow">In your wallet on QIE</span>
              <span className="value">
                {a ? money(a.token) : "—"}
                <span className="unit">{network.token}</span>
              </span>
              <span className="muted" style={{ fontSize: 13.5 }}>
                {a ? `${qie(a.qie)} QIE for gas` : ""}
              </span>
            </div>
          </div>

          <div className="split">
            <section className="sheet stack">
              <div className="stack tight">
                <p className="eyebrow">Step 1 · from Base</p>
                <h2>Bring USDC from Base</h2>
                <p className="muted">
                  Landfall turns USDC on Base into {network.token} in this wallet on QIE, with a little QIE for gas. You sign once in your
                  Base wallet; if it cannot complete, the USDC refunds on Base.
                </p>
              </div>
              <div className="field">
                <label htmlFor="bring">USDC to send</label>
                <input id="bring" className="input mono" inputMode="decimal" value={bring} onChange={(e) => setBring(e.target.value)} />
                <span className="hint">Landfall's fee comes out of this amount; the widget shows exactly what lands.</span>
              </div>
              {parseMoney(bring) ? (
                <LandfallArrive
                  network={network.key}
                  to={who}
                  amount={bring}
                  onStatus={(s) => {
                    setLandfall(s);
                    if (s.phase === "landed") account.refresh();
                  }}
                />
              ) : (
                <p className="notice">Enter an amount.</p>
              )}
              {landfall && (
                <p className={`notice ${landfall.phase === "landed" ? "ok" : landfall.phase === "halted" ? "error" : ""}`}>
                  Landfall reports: {landfall.phase}
                  {landfall.outcome ? ` (${landfall.outcome})` : ""}. {landfall.phase === "landed" ? "Your balance on QIE is refreshed below." : ""}
                </p>
              )}
            </section>

            <div className="stack">
              <section className="sheet stack">
                <div className="stack tight">
                  <p className="eyebrow">Step 2 · on QIE</p>
                  <h2>Add to your reserve</h2>
                  <p className="muted">Two transactions: an approval for exactly this amount, then the deposit. {network.token} has no permit.</p>
                </div>
                <div className="field">
                  <label htmlFor="deposit">{network.token} to add</label>
                  <input
                    id="deposit"
                    className="input mono"
                    inputMode="decimal"
                    placeholder={a ? money(a.token, 6) : ""}
                    value={deposit}
                    onChange={(e) => setDeposit(e.target.value)}
                  />
                  <span className="hint">Leave empty to add everything in your wallet.</span>
                </div>
                <div className="row">
                  <button
                    className="button seal"
                    disabled={!depositValue || !a || depositValue > a.token || !!depositAction.busy}
                    onClick={() =>
                      depositAction.run(`Added ${money(depositValue!)} to your reserve`, async (progress) => {
                        const client = await walletFor(network);
                        progress("Approving");
                        await ensureAllowance(network, client, depositValue!);
                        progress("Depositing");
                        const hash = await send(network, client, { address: surewordOf(network), abi: surewordAbi, functionName: "depositFor", args: [who, depositValue!] });
                        setDeposit("");
                        account.refresh();
                        holdings.refresh();
                        return hash;
                      })
                    }
                  >
                    Add to reserve
                  </button>
                </div>
                {depositAction.status}
              </section>

              <section className="sheet stack">
                <h3>Withdraw free reserve</h3>
                <div className="copy">
                  <input className="input mono" inputMode="decimal" placeholder={a ? money(a.reserve, 6) : ""} value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} aria-label="Amount to withdraw" />
                  <button
                    className="button ghost"
                    disabled={!withdrawValue || !a || withdrawValue > a.reserve || !!withdrawAction.busy}
                    onClick={() =>
                      withdrawAction.run(`Withdrew ${money(withdrawValue!)}`, async () => {
                        const hash = await send(network, await walletFor(network), { address: surewordOf(network), abi: surewordAbi, functionName: "withdraw", args: [withdrawValue!] });
                        setWithdrawAmount("");
                        account.refresh();
                        holdings.refresh();
                        return hash;
                      })
                    }
                  >
                    Withdraw
                  </button>
                </div>
                {withdrawAction.status}
              </section>
            </div>
          </div>
        </>
      )}

      {holdings.value && (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Sureword holds {money(holdings.value.held)} of its {money(holdings.value.cap)} {network.token} cap on {network.label}. The cap is fixed at
          deployment and stays until an independent review.
        </p>
      )}
    </div>
  );
}

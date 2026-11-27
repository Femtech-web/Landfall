import { useState } from "react";

import { short } from "../lib/format";
import { connect, disconnect, useWallet, walletErrorMessage } from "../lib/wallet";
import { Button } from "../ui/Button";
import { Callout } from "../ui/Callout";
import { Dialog } from "../ui/Dialog";
import styles from "./WalletButton.module.css";

export function WalletButton({ size = "sm" }: { size?: "sm" | "md" | "lg" }) {
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (wallet.account) {
    return (
      <div className={styles.connected}>
        {wallet.connected?.icon && <img src={wallet.connected.icon} alt="" width={16} height={16} />}
        <span className={styles.address}>{short(wallet.account)}</span>
        <button type="button" className={styles.disconnect} onClick={disconnect} aria-label="Disconnect wallet">
          ⏏
        </button>
      </div>
    );
  }

  return (
    <>
      <Button size={size} variant="secondary" onClick={() => setOpen(true)} busy={wallet.connecting}>
        Connect wallet
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Connect a wallet">
        <div className={styles.list}>
          {wallet.options.map((option) => (
            <button
              key={option.id}
              type="button"
              className={styles.option}
              onClick={async () => {
                setError(null);
                try {
                  await connect(option);
                  setOpen(false);
                } catch (e) {
                  setError(walletErrorMessage(e));
                }
              }}
            >
              {option.icon ? <img src={option.icon} alt="" width={28} height={28} /> : <span className={styles.blank} />}
              <span>{option.name}</span>
            </button>
          ))}
          {wallet.options.length === 0 && (
            <Callout tone="warn" title="No browser wallet found">
              Install MetaMask, Rabby or Coinbase Wallet, then reload. Landfall needs one signature from your wallet and never asks for gas on Base.
            </Callout>
          )}
          {error && <Callout tone="danger">{error}</Callout>}
        </div>
        <p className={styles.note}>Arriving on QIE takes one USDC signature, with no approval and no ETH. Leaving QIE takes an approval for the exact amount and a lock.</p>
      </Dialog>
    </>
  );
}

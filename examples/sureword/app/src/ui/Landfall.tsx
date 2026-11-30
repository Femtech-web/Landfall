import { LandfallPay, type LandfallStatus } from "@uselandfall/widget/react";
import type { Address } from "viem";

import { LANDFALL_ORIGIN, type NetworkKey } from "../lib/config.js";

/** What Landfall's widget reports. Informational only: Sureword re-reads balances on QIE before acting on it. */
export type { LandfallStatus };

/**
 * USDC on Base arrives as QUSDC at `to` on QIE, with a little QIE for gas, through Landfall's widget from npm
 * (`@uselandfall/widget`). The widget runs in Landfall's own iframe: Sureword never sees the depositor's keys or
 * Landfall's secrets.
 */
export function LandfallArrive(props: { network: NetworkKey; to: Address; amount: string; onStatus?: (s: LandfallStatus) => void }) {
  return (
    <LandfallPay
      className="landfall-frame"
      origin={LANDFALL_ORIGIN}
      network={props.network}
      kind="arrive"
      to={props.to}
      amount={props.amount}
      gas
      lock
      onStatus={props.onStatus}
    />
  );
}

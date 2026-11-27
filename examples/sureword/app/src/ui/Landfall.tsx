import { useEffect, useRef } from "react";
import type { Address } from "viem";

import { LANDFALL_ORIGIN, type NetworkKey } from "../lib/config.js";

/** What Landfall's widget reports. Informational only: Sureword re-reads balances on QIE before acting on it. */
export interface LandfallStatus {
  id: string;
  phase: "underway" | "landed" | "unwinding" | "refunded" | "expired" | "halted";
  outcome?: string;
}

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "landfall-pay": React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        network?: string;
        kind?: string;
        amount?: string;
        to?: string;
        gas?: string;
        lock?: string;
      };
    }
  }
}

let loading: Promise<void> | null = null;

/** Adds Landfall's public widget script once, exactly as its documentation shows any site doing. */
function loadWidget(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${LANDFALL_ORIGIN}/widget/v1.js`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      reject(new Error("Landfall's widget could not be loaded."));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * USDC on Base arrives as QUSDC at `to` on QIE, with a little QIE for gas, through Landfall's hosted widget. The
 * widget runs in Landfall's own iframe: Sureword never sees the depositor's keys or Landfall's secrets.
 */
export function LandfallArrive(props: { network: NetworkKey; to: Address; amount: string; onStatus?: (s: LandfallStatus) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const onStatus = useRef(props.onStatus);
  onStatus.current = props.onStatus;

  useEffect(() => {
    void loadWidget().catch(() => undefined);
    const el = ref.current;
    if (!el) return;
    const listener = (e: Event) => onStatus.current?.((e as CustomEvent<LandfallStatus>).detail);
    el.addEventListener("landfall:status", listener);
    return () => el.removeEventListener("landfall:status", listener);
  }, []);

  // The widget reads its attributes once, when it connects; a new key gives it fresh ones. Its events bubble, so the
  // listener sits on this wrapper and survives the remount.
  return (
    <div className="landfall-frame" ref={ref}>
      <landfall-pay key={`${props.network}:${props.to}:${props.amount}`} network={props.network} kind="arrive" to={props.to} amount={props.amount} gas="yes" lock="" />
    </div>
  );
}

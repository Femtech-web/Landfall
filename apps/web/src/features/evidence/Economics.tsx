import { fromJson } from "@landfall/sdk";
import { useEffect, useState } from "react";

import { NETWORKS, type NetworkKey } from "../../config/networks";
import { usdc } from "../../lib/format";
import { Badge } from "../../ui/Badge";
import styles from "./EvidencePage.module.css";

type Lines = { sourceGas: bigint; destinationGas: bigint; claimGas: bigint; gasDrop: bigint };
interface IntentBooks {
  status: string;
  revenue: bigint;
  quoted: (Lines & { rebalancing: bigint; margin: bigint }) | null;
  actual: Lines & { failed: bigint };
  net: bigint;
}
interface Books {
  valuation: "actual" | "mainnet-equivalent";
  intents: { total: number; completed: number; unwound: number; open: number };
  revenue: { fees: bigint; tips: bigint; total: bigint };
  costs: Lines & { failed: bigint; total: bigint };
  quoted: Lines & { rebalancing: bigint; margin: bigint };
  net: { beforeRebalancing: bigint; afterRebalancingReserve: bigint };
  perIntent: IntentBooks[];
}

const LINES: [keyof Lines, string][] = [
  ["sourceGas", "Base gas"],
  ["destinationGas", "QIE gas"],
  ["claimGas", "Claim grants"],
  ["gasDrop", "Gas delivered"],
];

const sum = (items: IntentBooks[], pick: (e: IntentBooks) => bigint) => items.reduce((a, e) => a + pick(e), 0n);
const money = (v: bigint) => `${v < 0n ? "−" : ""}$${usdc(v < 0n ? -v : v, 4)}`;

/** The filler's books, read live from its own ledger of receipts. */
export function Economics({ network }: { network: NetworkKey }) {
  const profile = NETWORKS[network];
  const [books, setBooks] = useState<Books | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch(new URL("/v1/economics", profile.relayerUrl), { signal: AbortSignal.timeout(20_000) })
      .then(async (r) => {
        const body = r.ok ? fromJson<Partial<Books>>(await r.text()) : null;
        // Only a complete ledger is shown; an error body or a cut-off answer reads as "did not answer".
        if (!body?.intents || !body.revenue || !body.costs || !body.net || !Array.isArray(body.perIntent)) throw new Error("no ledger");
        setBooks(body as Books);
      })
      .catch(() => setError(true));
  }, [profile]);

  if (error) return <p className={styles.muted}>The {profile.label.toLowerCase()} relayer did not answer; its ledger will show here when it does.</p>;
  if (!books) return <p className={styles.muted}>Reading the ledger…</p>;
  if (books.intents.total === 0) return <p className={styles.muted}>No intents with recorded receipts yet.</p>;

  const completed = books.perIntent.filter((e) => e.status === "redeemed");
  const unwound = books.perIntent.filter((e) => e.status === "expired");
  return (
    <div className={styles.books}>
      <div className={styles.booksHead}>
        <Badge tone={books.valuation === "actual" ? "sea" : "brass"}>{books.valuation === "actual" ? "Actual receipts" : "Mainnet-equivalent"}</Badge>
        <span>
          {books.intents.completed} completed · {books.intents.unwound} unwound · {books.intents.open} open
          {books.valuation !== "actual" && " · testnet gas units valued at the mainnet gas and token prices of the moment"}
        </span>
      </div>
      <table className={styles.ledger}>
        <thead>
          <tr>
            <th>Completed intents</th>
            <th>Quoted in fees</th>
            <th>Actually paid</th>
          </tr>
        </thead>
        <tbody>
          {LINES.map(([key, label]) => (
            <tr key={key}>
              <td>{label}</td>
              <td>{money(sum(completed, (e) => e.quoted?.[key] ?? 0n))}</td>
              <td>{money(sum(completed, (e) => e.actual[key]))}</td>
            </tr>
          ))}
          <tr>
            <td>Failed transactions</td>
            <td>–</td>
            <td>{money(sum(completed, (e) => e.actual.failed))}</td>
          </tr>
          <tr className={styles.ledgerTotal}>
            <td>Fees earned</td>
            <td colSpan={2}>{money(books.revenue.fees)}</td>
          </tr>
        </tbody>
      </table>
      <dl className={styles.booksNet}>
        <div>
          <dt>Unwinds: cost / tips earned</dt>
          <dd>
            {money(sum(unwound, (e) => e.actual.sourceGas + e.actual.destinationGas + e.actual.claimGas + e.actual.gasDrop + e.actual.failed))} / {money(books.revenue.tips)}
          </dd>
        </div>
        <div>
          <dt>Net, before rebalancing</dt>
          <dd>{money(books.net.beforeRebalancing)}</dd>
        </div>
        <div>
          <dt>Net, after reserving {money(books.quoted.rebalancing)} for rebalancing</dt>
          <dd className={books.net.afterRebalancingReserve >= 0n ? styles.positive : styles.negative}>{money(books.net.afterRebalancingReserve)}</dd>
        </div>
      </dl>
    </div>
  );
}

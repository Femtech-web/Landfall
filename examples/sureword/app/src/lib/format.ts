import { formatUnits, parseUnits } from "viem";

import { TOKEN_DECIMALS } from "./config.js";

export const money = (v: bigint, digits = 2) => {
  const n = Number(formatUnits(v, TOKEN_DECIMALS));
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, n !== 0 && Math.abs(n) < 0.01 ? 6 : digits) });
};

export const parseMoney = (s: string): bigint | null => {
  if (!/^\d+(\.\d{0,6})?$/.test(s.trim())) return null;
  return parseUnits(s.trim(), TOKEN_DECIMALS);
};

export const qie = (wei: bigint) => Number(formatUnits(wei, 18)).toLocaleString("en-US", { maximumFractionDigits: 4 });

export const short = (s: string, head = 6, tail = 4) => (s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`);

export const date = (seconds: bigint | number) =>
  new Date(Number(seconds) * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function duration(seconds: number | bigint): string {
  let s = Math.max(0, Number(seconds));
  const units: [string, number][] = [["d", 86_400], ["h", 3_600], ["m", 60], ["s", 1]];
  const parts: string[] = [];
  for (const [label, size] of units) {
    if (s >= size && parts.length < 2) {
      parts.push(`${Math.floor(s / size)}${label}`);
      s %= size;
    }
  }
  return parts.join(" ") || "0s";
}

export const percent = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

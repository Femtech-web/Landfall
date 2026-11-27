import { formatUnits } from "viem";

export const usdc = (amount: bigint, digits = 2) => {
  const value = Number(formatUnits(amount, 6));
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 6) });
};

export const native = (amount: bigint, digits = 4) =>
  Number(formatUnits(amount, 18)).toLocaleString("en-US", { maximumFractionDigits: digits });

export const short = (value: string, head = 6, tail = 4) =>
  value.length <= head + tail + 2 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;

export const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const elapsed = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return s % 60 === 0 ? `${m}m` : `${m}m ${s % 60}s`;
};

export const duration = (seconds: number) => {
  if (seconds < 90) return `${seconds} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(seconds % 3600 === 0 ? 0 : 1)} h`;
};

export const dateTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

import { useId } from "react";

/** The Landfall mark: a route arcing across open water to its landing point, on Landfall's land-to-sea gradient. */
export function LogoMark({ size = 30 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d6fb8f" />
          <stop offset="0.5" stopColor="#8ff0b2" />
          <stop offset="1" stopColor="#55e0d4" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill={`url(#${id})`} />
      <path d="M7.5 22.5c2.6-.6 4-5.6 8-7.6s7.4-1.4 9-5.9" fill="none" stroke="#0a0811" strokeWidth="2.3" strokeLinecap="round" strokeDasharray="0.1 4" />
      <circle cx="7.5" cy="22.5" r="2.4" fill="#0a0811" />
      <circle cx="24.6" cy="9" r="3.3" fill="#fff" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <LogoMark />
      <span style={{ fontFamily: "var(--font-display)", fontWeight: 680, fontSize: 19, letterSpacing: "-0.04em" }}>Landfall</span>
    </span>
  );
}

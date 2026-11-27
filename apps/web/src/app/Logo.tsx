/** The Landfall mark: a route arcing across open water to a landing point. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="var(--ink)" />
      <path d="M7 23c3-1 4-6 8-8s7-1 9-6" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.1 4.2" />
      <circle cx="7" cy="23" r="2.2" fill="var(--paper)" />
      <path d="M24 9V4.5l4 1.6-4 1.6" fill="var(--signal)" stroke="var(--signal)" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="24" cy="9.5" r="2.6" fill="var(--signal)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <LogoMark />
      <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 20, letterSpacing: "-0.03em" }}>Landfall</span>
    </span>
  );
}

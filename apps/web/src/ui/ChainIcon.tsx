import { useId } from "react";

/** Simplified marks for telling chains apart at a glance. Unknown chains get a neutral disc with their initial. */
export function ChainIcon({ chain, size = 22 }: { chain: string; size?: number }) {
  const id = useId();
  const key = chain.toLowerCase();
  const svg = (children: React.ReactNode) => (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden style={{ flex: "none", display: "block" }}>
      {children}
    </svg>
  );
  if (key.startsWith("base")) return svg(<><circle cx="16" cy="16" r="16" fill="#0052ff" /><path d="M16 26.5a10.5 10.5 0 1 0-10.45-11.6H19.6v2.2H5.55A10.5 10.5 0 0 0 16 26.5z" fill="#fff" /></>);
  if (key.startsWith("ethereum") || key === "sepolia")
    return svg(<><circle cx="16" cy="16" r="16" fill="#627eea" /><path d="M16 5l-6.5 11L16 19.8l6.5-3.8z" fill="#fff" fillOpacity=".9" /><path d="M16 21.1l-6.5-3.8L16 27l6.5-9.7z" fill="#fff" /></>);
  if (key.startsWith("arbitrum"))
    return svg(
      <>
        <circle cx="16" cy="16" r="16" fill="#213147" />
        <path d="M16 6.2l8.5 4.9v9.8L16 25.8l-8.5-4.9v-9.8z" fill="none" stroke="#12aaff" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M12.3 21.4l4.1-10.6M16.4 13.9l3.6 7.5" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
      </>,
    );
  if (key.startsWith("optimism") || key.startsWith("op"))
    return svg(<><circle cx="16" cy="16" r="16" fill="#ff0420" /><text x="16" y="20.5" textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="800" fontSize="12" fill="#fff">OP</text></>);
  if (key.startsWith("qie"))
    return svg(
      <>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff4d9a" />
            <stop offset="1" stopColor="#7f9dff" />
          </linearGradient>
        </defs>
        <circle cx="16" cy="16" r="16" fill={`url(#${id})`} />
        <circle cx="15" cy="15" r="6.4" fill="none" stroke="#0a0811" strokeWidth="2.6" />
        <path d="M18.6 18.6l4.4 4.4" stroke="#0a0811" strokeWidth="2.6" strokeLinecap="round" />
      </>,
    );
  return svg(<><circle cx="16" cy="16" r="16" fill="#2a2338" /><text x="16" y="21" textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="700" fontSize="13" fill="#f6f2fb">{chain[0]?.toUpperCase()}</text></>);
}

import { useState } from "react";

import { short } from "../lib/format";
import styles from "./Hash.module.css";

/** A hash or address in mono, shortened, with copy and an optional explorer link. */
export function Hash({ value, href, head = 6, tail = 4, full }: { value: string; href?: string; head?: number; tail?: number; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // Clipboard blocked; the value is still selectable.
    }
  };
  const text = full ? value : short(value, head, tail);
  return (
    <span className={styles.hash}>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" title={value}>
          {text}
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
            <path d="M4 2h6v6M10 2 3 9" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </a>
      ) : (
        <span title={value}>{text}</span>
      )}
      <button type="button" onClick={copy} className={styles.copy} aria-label={`Copy ${value}`}>
        {copied ? "copied" : "copy"}
      </button>
    </span>
  );
}

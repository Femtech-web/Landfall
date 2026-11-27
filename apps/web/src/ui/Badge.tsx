import type { ReactNode } from "react";

import styles from "./Badge.module.css";

export type Tone = "neutral" | "sea" | "brass" | "signal" | "danger" | "ink";

export function Badge({ tone = "neutral", dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={`${styles.badge} ${styles[tone]}`}>
      {dot && <span className={styles.dot} aria-hidden />}
      {children}
    </span>
  );
}

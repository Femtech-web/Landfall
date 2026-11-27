import type { HTMLAttributes, ReactNode } from "react";

import styles from "./Panel.module.css";

export function Panel({ children, className, tone = "default", ...rest }: HTMLAttributes<HTMLElement> & { children: ReactNode; tone?: "default" | "sunken" | "night" }) {
  return (
    <section className={`${styles.panel} ${styles[tone]} ${className ?? ""}`} {...rest}>
      {children}
    </section>
  );
}

export function Stat({ value, label, tone }: { value: ReactNode; label: ReactNode; tone?: "sea" | "signal" }) {
  return (
    <div className={styles.stat}>
      <span className={`${styles.value} ${tone ? styles[tone] : ""}`}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}

export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

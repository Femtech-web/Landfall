import { motion } from "motion/react";
import { type ReactNode, useId } from "react";

import styles from "./Segmented.module.css";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  detail?: ReactNode;
  disabled?: boolean;
}

/** A row of mutually exclusive choices with a sliding indicator (radiogroup semantics). */
export function Segmented<T extends string>({ options, value, onChange, label, size = "md" }: { options: SegmentOption<T>[]; value: T; onChange(v: T): void; label: string; size?: "sm" | "md" | "lg" }) {
  const group = useId();
  return (
    <div className={`${styles.group} ${styles[size]}`} role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={option.disabled}
            className={`${styles.option} ${active ? styles.active : ""}`}
            onClick={() => onChange(option.value)}
          >
            {active && <motion.span layoutId={group} className={styles.indicator} transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
            <span className={styles.label}>{option.label}</span>
            {option.detail && <span className={styles.detail}>{option.detail}</span>}
          </button>
        );
      })}
    </div>
  );
}

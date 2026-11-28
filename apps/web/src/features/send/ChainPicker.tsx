import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import type { SourceProfile } from "../../config/networks";
import { ChainIcon } from "../../ui/ChainIcon";
import styles from "./SendPage.module.css";

/** "From [chain ▾]": where the USDC leaves from. Only chains with a deployed escrow are offered. */
export function ChainPicker({ sources: all, value, onChange }: { sources: SourceProfile[]; value: string; onChange(key: string): void }) {
  const sources = all.filter((s) => s.live);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = sources.find((s) => s.key === value) ?? sources[0]!;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className={styles.picker} ref={root}>
      <span className={styles.pickerLabel}>From</span>
      <button type="button" className={styles.pickerButton} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ChainIcon chain={current.key} size={20} />
        <span>{current.name}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={open ? styles.chevronOpen : ""}>
          <path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <span className={styles.pickerTo}>
        to <ChainIcon chain="qie" size={18} /> QIE
      </span>
      <AnimatePresence>
        {open && (
          <motion.ul
            className={styles.pickerMenu}
            role="listbox"
            aria-label="Send from"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
          >
            {sources.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  role="option"
                  aria-selected={s.key === value}
                  disabled={!s.live}
                  onClick={() => {
                    onChange(s.key);
                    setOpen(false);
                  }}
                >
                  <ChainIcon chain={s.key} size={24} />
                  <span>{s.name}</span>
                  {s.live ? s.key === value && <span className={styles.pickerCheck}>✓</span> : <em>soon</em>}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

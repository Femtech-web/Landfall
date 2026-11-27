import { type InputHTMLAttributes, type ReactNode, useId } from "react";

import styles from "./Field.module.css";

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  suffix?: ReactNode;
  mono?: boolean;
  large?: boolean;
}

export function Field({ label, hint, error, suffix, mono, large, className, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className={`${styles.field} ${className ?? ""}`}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={`${styles.control} ${error ? styles.invalid : ""} ${large ? styles.large : ""}`}>
        <input
          id={id}
          className={mono ? styles.mono : undefined}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={hint || error ? `${id}-note` : undefined}
          autoComplete="off"
          spellCheck={false}
          {...input}
        />
        {suffix && <span className={styles.suffix}>{suffix}</span>}
      </div>
      {(error || hint) && (
        <p id={`${id}-note`} className={error ? styles.error : styles.hint}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

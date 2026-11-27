import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router";

import styles from "./Button.module.css";
import { Spinner } from "./Spinner";

type Variant = "primary" | "secondary" | "ghost" | "quiet";
type Size = "sm" | "md" | "lg";

interface Common {
  variant?: Variant | undefined;
  size?: Size | undefined;
  block?: boolean | undefined;
  icon?: ReactNode;
  trailing?: ReactNode;
}

const cls = ({ variant = "primary", size = "md", block }: Common, extra?: string) =>
  [styles.button, styles[variant], styles[size], block ? styles.block : "", extra ?? ""].join(" ");

export function Button({ variant, size, block, icon, trailing, busy, children, className, disabled, ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return (
    <button className={cls({ variant, size, block }, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Spinner size={14} /> : icon}
      <span>{children}</span>
      {trailing}
    </button>
  );
}

export function ButtonLink({ variant, size, block, icon, trailing, children, className, to, ...rest }: Common & AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const external = /^https?:/.test(to);
  const content = (
    <>
      {icon}
      <span>{children}</span>
      {trailing}
    </>
  );
  return external ? (
    <a className={cls({ variant, size, block }, className)} href={to} target="_blank" rel="noreferrer" {...rest}>
      {content}
    </a>
  ) : (
    <Link className={cls({ variant, size, block }, className)} to={to} {...rest}>
      {content}
    </Link>
  );
}

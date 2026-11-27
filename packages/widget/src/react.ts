"use client";

import { type CSSProperties, createElement, useEffect, useRef } from "react";

import { type LandfallHandlers, type LandfallPayOptions, type MountedLandfallPay, mountLandfallPay } from "./index.js";

export type { LandfallPayOptions, LandfallStatus, LandfallSubmitted } from "./index.js";

export interface LandfallPayProps extends LandfallPayOptions, LandfallHandlers {
  /** The Landfall host serving the widget. Defaults to the public one. */
  origin?: string | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
}

/**
 * Landfall's widget as a React component. Works in React 18 and 19 and in Next.js: server rendering emits only the
 * container, and the widget mounts in the browser.
 */
export function LandfallPay({ origin, className, style, onStatus, onSubmitted, ...options }: LandfallPayProps) {
  const container = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedLandfallPay | null>(null);
  const handlers = useRef<LandfallHandlers>({});
  handlers.current = { onStatus, onSubmitted };
  const latest = useRef(options);
  latest.current = options;
  const key = JSON.stringify(options);

  useEffect(() => {
    mounted.current = mountLandfallPay(
      container.current!,
      latest.current,
      { onStatus: (s) => handlers.current.onStatus?.(s), onSubmitted: (s) => handlers.current.onSubmitted?.(s) },
      origin,
    );
    return () => {
      mounted.current?.destroy();
      mounted.current = null;
    };
  }, [origin]);

  useEffect(() => {
    mounted.current?.update(latest.current);
  }, [key]);

  return createElement("div", { ref: container, className, style });
}

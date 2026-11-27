import { useCallback, useEffect, useRef, useState } from "react";
import type { Hex } from "viem";

import type { Draft } from "./commitment.js";
import { encodeDraft, decodeDraft } from "./commitment.js";

/**
 * The full terms live only with the parties. This browser keeps the drafts it has seen, by commitment id, so the
 * commitment page can show them and check them against the on-chain id. Nothing here is needed for safety.
 */
const KEY = "sureword.drafts";

function all(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveDraft(id: Hex, draft: Draft) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all(), [id.toLowerCase()]: encodeDraft(draft) }));
  } catch {
    // Storage unavailable: the link itself still carries the draft.
  }
}

export function loadDraft(id: Hex): Draft | null {
  const encoded = all()[id.toLowerCase()];
  if (!encoded) return null;
  try {
    return decodeDraft(encoded);
  } catch {
    return null;
  }
}

/** Runs a read, re-runs it on `refresh()` and every `everyMs`, and keeps the last good value while it reloads. */
export function useRead<T>(read: (() => Promise<T>) | null, deps: unknown[], everyMs = 0) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  const current = useRef(read);
  current.current = read;

  useEffect(() => {
    let live = true;
    if (!current.current) {
      setValue(null);
      return;
    }
    current.current().then(
      (v) => live && (setValue(v), setError(null), setLoaded(true)),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  useEffect(() => {
    if (!everyMs) return;
    const timer = setInterval(() => setTick((t) => t + 1), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { value, error, loaded, refresh };
}

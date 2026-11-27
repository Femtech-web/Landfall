import { useEffect, useState } from "react";

import styles from "./DocsPage.module.css";

export interface Tab {
  label: string;
  lang: string;
  code: string;
}

export type Segment = { kind: "markdown"; text: string } | { kind: "tabs"; tabs: Tab[] };

/**
 * Splits a doc into markdown and tab groups. A group is a run of fenced blocks between `<!-- tabs -->` and
 * `<!-- /tabs -->`; each fence's info string is its language followed by the tab's label (```tsx React).
 */
export function segments(source: string): Segment[] {
  const out: Segment[] = [];
  const group = /<!-- tabs -->\n([\s\S]*?)<!-- \/tabs -->/g;
  let last = 0;
  for (const match of source.matchAll(group)) {
    out.push({ kind: "markdown", text: source.slice(last, match.index) });
    const tabs = [...match[1]!.matchAll(/```(\S+)[ \t]+([^\n]+)\n([\s\S]*?)\n```/g)].map(([, lang, label, code]) => ({ lang: lang!, label: label!.trim(), code: code! }));
    out.push({ kind: "tabs", tabs });
    last = match.index + match[0].length;
  }
  out.push({ kind: "markdown", text: source.slice(last) });
  return out;
}

const KEY = "landfall.docs.framework";
const listeners = new Set<(label: string) => void>();

function remembered(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** One choice of framework applies to every tab group on the page, and is remembered for the next visit. */
function choose(label: string) {
  try {
    localStorage.setItem(KEY, label);
  } catch {
    // Without storage the choice lasts for this page only.
  }
  for (const listener of listeners) listener(label);
}

export function CodeTabs({ tabs }: { tabs: Tab[] }) {
  const [preferred, setPreferred] = useState<string | null>(remembered);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    listeners.add(setPreferred);
    return () => void listeners.delete(setPreferred);
  }, []);
  const active = tabs.find((t) => t.label === preferred) ?? tabs[0]!;

  return (
    <div className={styles.tabs}>
      <div className={styles.tabBar} role="tablist" aria-label="Framework">
        {tabs.map((t) => (
          <button key={t.label} type="button" role="tab" aria-selected={t === active} className={styles.tab} onClick={() => choose(t.label)}>
            {t.label}
          </button>
        ))}
        <button
          type="button"
          className={styles.copy}
          onClick={() =>
            navigator.clipboard.writeText(active.code).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              },
              () => undefined,
            )
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre role="tabpanel">
        <code className={`language-${active.lang}`}>{active.code}</code>
      </pre>
    </div>
  );
}

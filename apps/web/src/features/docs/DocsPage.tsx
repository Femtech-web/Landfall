import { marked } from "marked";
import { type MouseEvent, useMemo } from "react";
import { NavLink, useNavigate, useParams } from "react-router";

import security from "../../../../../docs/security/settlement-guarantees.md?raw";
import { CodeTabs, segments } from "./CodeTabs";
import styles from "./DocsPage.module.css";

const pages = import.meta.glob<string>("../../content/docs/*.md", { query: "?raw", import: "default", eager: true });
const source = (file: string) => pages[`../../content/docs/${file}`] ?? "";

const DOCS = [
  { slug: "", title: "Overview", body: source("01-overview.md") },
  { slug: "how-it-works", title: "How it works", body: source("02-how-it-works.md") },
  { slug: "security", title: "Security model", body: security },
  { slug: "sdk", title: "SDK", body: source("03-sdk.md") },
  { slug: "widget", title: "Widget", body: source("04-widget.md") },
  { slug: "integrations", title: "Integrations", body: source("05-integrations.md") },
  { slug: "recovery", title: "Recovery", body: source("06-recovery.md") },
  { slug: "faq", title: "FAQ", body: source("07-faq.md") },
];

export function DocsPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const doc = DOCS.find((d) => d.slug === slug) ?? DOCS[0]!;
  const parts = useMemo(
    () => segments(doc.body).map((s) => (s.kind === "markdown" ? { ...s, html: marked.parse(s.text, { async: false, gfm: true }) } : s)),
    [doc],
  );
  const index = DOCS.indexOf(doc);
  const next = DOCS[index + 1];

  // Keep internal links inside the app instead of reloading the page.
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const anchor = (e.target as HTMLElement).closest("a");
    const href = anchor?.getAttribute("href");
    if (href?.startsWith("/") && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      navigate(href);
    }
  };

  return (
    <div className={`container ${styles.page}`}>
      <nav className={styles.nav} aria-label="Documentation">
        <p className="eyebrow">Documentation</p>
        {DOCS.map((d) => (
          <NavLink key={d.slug} to={d.slug ? `/docs/${d.slug}` : "/docs"} end className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ""}`}>
            {d.title}
          </NavLink>
        ))}
      </nav>
      <article className={styles.prose} onClick={onClick}>
        {parts.map((part, i) => (part.kind === "tabs" ? <CodeTabs key={i} tabs={part.tabs} /> : <div key={i} dangerouslySetInnerHTML={{ __html: part.html }} />))}
        {next && (
          <NavLink to={`/docs/${next.slug}`} className={styles.next ?? ""}>
            <span className="eyebrow">Next</span>
            <strong>{next.title} →</strong>
          </NavLink>
        )}
      </article>
    </div>
  );
}

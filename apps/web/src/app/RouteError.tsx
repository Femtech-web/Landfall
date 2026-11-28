import { useRouteError } from "react-router";

import { Button } from "../ui/Button";

/** Shown instead of a blank page if a page fails to render. Funds never depend on this site: intents finish from their recovery file. */
export function RouteError() {
  const error = useRouteError() as Error | undefined;
  return (
    <div className="container" style={{ padding: "96px 0", display: "grid", gap: 16, justifyItems: "start", maxWidth: 640 }}>
      <p className="eyebrow">Something went wrong</p>
      <h1 style={{ fontSize: "var(--text-3xl)" }}>This page could not be shown.</h1>
      <p style={{ color: "var(--ink-3)" }}>
        Nothing you signed is affected: every intent finishes or refunds on chain, and its recovery file works without this site.
        {error?.message ? ` (${error.message})` : ""}
      </p>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}

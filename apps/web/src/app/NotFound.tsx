import { ButtonLink } from "../ui/Button";

export function NotFound() {
  return (
    <div className="container" style={{ padding: "96px 0", display: "grid", gap: 16, justifyItems: "start" }}>
      <p className="eyebrow">404 · uncharted</p>
      <h1 style={{ fontSize: "var(--text-3xl)" }}>Nothing on the chart here.</h1>
      <ButtonLink to="/" variant="secondary">
        Back to port
      </ButtonLink>
    </div>
  );
}

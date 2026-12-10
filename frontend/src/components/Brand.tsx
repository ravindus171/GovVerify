import { Link } from "react-router-dom";

export function Brand({ tone = "dark", linked = true }: { tone?: "light" | "dark"; linked?: boolean }) {
  const mark = (
    <>
      <svg viewBox="0 0 64 64" width="32" height="32" aria-hidden="true" className="shrink-0">
        <circle cx="32" cy="32" r="26" fill="none" stroke={tone === "light" ? "#fff" : "#0b1b3f"} strokeWidth="4.5" strokeLinecap="round" strokeDasharray="132 31.4" transform="rotate(-9 32 32)" />
        <polyline points="19,34 28,43 52,15" fill="none" stroke="#ff8a1f" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>sentriq</span>
    </>
  );
  return linked ? <Link to="/" className="brand" aria-label="Sentriq">{mark}</Link> : <span className="brand" aria-label="Sentriq">{mark}</span>;
}

// Isolated component fixtures. Never sends investigations or campaign mutations.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import "@fontsource/inter/latin-400.css";
import "@fontsource/noto-sans-sinhala/sinhala-400.css";
import "@fontsource/noto-sans-tamil/tamil-400.css";
import i18n from "../src/i18n";
import "../src/styles.css";
import { api } from "../src/api";
import { Assistance } from "../src/features/investigation/Assistance";
import { CampaignDetails } from "../src/features/campaigns/CampaignComponents";
import { ApiError, type InvestigationSession } from "../src/domain/models";

const session: InvestigationSession = {
  id: "isolated-qa",
  revision: 1,
  status: "running",
  claims: null,
  question: null,
  events: [],
  result: null,
  capabilities: { draft: true, followUp: true, clarify: false },
};
let fail = false;
function QA() {
  const [calls, setCalls] = useState(0);
  // Only this test entrypoint replaces providers. Production entrypoints are untouched.
  api.services = async () => [];
  api.draft = async () => {
    setCalls((n) => n + 1);
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (fail) {
      fail = false;
      throw new ApiError("unavailable");
    }
    return {
      language: "en",
      subject: "Synthetic QA report",
      text: "Synthetic QA report.\nI have attached a screenshot of the original message.\nSuspicious URL: https://untrusted.example/path",
      recipients: [
        { name: "QA email destination", contact: "qa@example.test" },
        { name: "QA web destination", contact: "https://example.test/report" },
        { name: "QA phone destination", contact: "+94 11 000 0000" },
      ],
    };
  };
  api.follow = async () => ({
    text:
      "### Findings\n\n**Bold finding** and *italic context* with `inline code`.\n\n- First item\n- Second item\n\n1. Keep evidence\n2. Review carefully\n\n[Untrusted website](https://untrusted.example/path)\n\nhttps://" +
      "long-untrusted-domain-".repeat(12) +
      ".example/path\n\n<script>alert('unsafe')</script>\n<img src=x onerror=alert(1)>\n\nPartial **markdown",
    language: "en",
    references: [],
  });
  return (
    <main className="shell stack">
      <h1>sentriq isolated refinement QA</h1>
      <p>Synthetic component fixtures. No real reports or provider requests.</p>
      <label>
        QA language
        <select
          aria-label="QA language"
          defaultValue={i18n.language}
          onChange={(e) => void i18n.changeLanguage(e.target.value)}
        >
          <option value="en">English</option>
          <option value="si">සිංහල</option>
          <option value="ta">தமிழ்</option>
        </select>
      </label>
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => {
          fail = true;
        }}
      >
        Fail next draft
      </button>
      <output>Draft calls: {calls}</output>
      <Assistance s={session} />
      <section className="panel">
        <CampaignDetails
          item={{
            id: "qa-campaign",
            title: "Synthetic campaign",
            service_id: "qa",
            report_count: 3,
            warning: {
              en: "Synthetic English warning",
              si: "කෘත්‍රිම පරීක්ෂණ අනතුරු ඇඟවීම",
              ta: "செயற்கைச் சோதனை எச்சரிக்கை",
            },
            tactics: [],
            indicators: {
              hosts: ["untrusted.example", "https://untrusted.example/path"],
              senders: ["QA-SENDER"],
              phones: ["+94 11 000 0000"],
            },
            first_reported: "2026-12-01T00:00:00Z",
            approved_at: "2026-12-02T00:00:00Z",
            demo: true,
          }}
        />
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <RouterProvider
    router={createMemoryRouter([{ path: "/", element: <QA /> }])}
  />,
);

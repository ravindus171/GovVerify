import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ShieldCheck, LockKeyhole, LifeBuoy } from "lucide-react";
import { VerificationComposer } from "../features/input/VerificationComposer";

export default function Verify() {
  const { t } = useTranslation();
  return (
    <>
      <header className="page-heading">
        <div>
          <span className="section-kicker">
            <ShieldCheck size={18} />
            {t("verify")}
          </span>
          <h1>{t("beginCheck")}</h1>
          <p>{t("how1Desc")}</p>
        </div>
      </header>
      <div className="workspace-grid check-layout">
        <VerificationComposer />
        <aside className="stack">
          <section className="panel prep">
            <h2>
              <LockKeyhole size={21} />
              {t("privacyTitle")}
            </h2>
            <p>{t("privacyHint")}</p>
            <Link className="text-link" to="/about#privacy">
              {t("privacyPolicy")}
            </Link>
          </section>
          <section className="panel">
            <h2>{t("how")}</h2>
            <ol className="procedure-list">
              {["how1Desc", "how2Desc", "how3Desc"].map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ol>
          </section>
          <Link className="btn btn-outline icon-line" to="/emergency">
            <LifeBuoy size={18} />
            {t("emergencyTitle")}
          </Link>
        </aside>
      </div>
    </>
  );
}

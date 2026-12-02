import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HomeSection } from "./HomeSection";
import {
  BookOpenCheck,
  ChevronRight,
  FileSearch,
  Globe2,
  Layers2,
  ListChecks,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import { Disclosure } from "../../components/common";

export function HowItWorksSection() {
  const { t, i18n } = useTranslation();
  return (
    <HomeSection
      className="home-process"
      id="how-it-works"
      aria-labelledby="process-heading"
    >
      <div className="section-heading">
        <h2 id="process-heading">{t("how")}</h2>
        <Link className="text-link" to="/about#methodology">
          {t("readMethod")}
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <ol className="process-steps" role="list">
        {(
          [
            ["how1", MessageCircle],
            ["how2", Layers2],
            ["how3", ShieldCheck],
          ] as const
        ).map(([key, Icon], index) => (
          <li key={key}>
            <div className="process-symbols" aria-hidden="true">
              <span className="process-index">
                {(index + 1).toLocaleString(i18n.language, {
                  minimumIntegerDigits: 2,
                })}
              </span>
              <Icon size={27} strokeWidth={1.5} />
            </div>
            <h3>{t(key)}</h3>
            <p>{t(key + "Desc")}</p>
          </li>
        ))}
      </ol>
      <Disclosure title={t("whyGovVerify")}>
        <div className="why-layout">
          <div className="why-intro">
            <p className="why-statement">{t("homeWhyStatement")}</p>
            <p>{t("homeWhyIntro")}</p>
            <Link to="/about">
              {t("homeUnderstand")}
              <ChevronRight size={16} />
            </Link>
          </div>
          <div className="why-features">
            {(
              [
                ["homeProcedure", ListChecks],
                ["homeEvidence", BookOpenCheck],
                ["homeAdaptive", FileSearch],
                ["homeLanguages", Globe2],
              ] as const
            ).map(([key, Icon]) => (
              <article key={key}>
                <Icon size={17} strokeWidth={1.5} aria-hidden="true" />
                <h3>{t(key)}</h3>
                <p>{t(key + "Body")}</p>
              </article>
            ))}
          </div>
        </div>
      </Disclosure>
    </HomeSection>
  );
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Landmark,
  LifeBuoy,
  MessageSquareWarning,
} from "lucide-react";
import { HeroSection } from "./home/HeroSection";
import { HowItWorksSection } from "./home/HowItWorksSection";
import { RadarSection } from "../features/campaigns/CampaignComponents";
import { Disclosure } from "../components/common";

export default function Home() {
  const { t } = useTranslation(),
    [sign, setSign] = useState("deadline");
  return (
    <>
      <HeroSection />
      <HowItWorksSection />
      <section className="sample-band">
        <div className="editorial-inner">
          <div>
            <MessageSquareWarning size={32} />
            <h2>{t("readMessage")}</h2>
            <p>{t("sampleIntro")}</p>
          </div>
          <div className="sample-paper" aria-live="polite">
            <small>{t("exampleLabel")}</small>
            <blockquote>
              “{t("sampleLead")}{" "}
              <mark>
                {t(sign === "deadline" ? "sampleDeadline" : "sampleLink")}
              </mark>
              ”
            </blockquote>
            <p>{t(sign === "deadline" ? "deadlineHelp" : "linkHelp")}</p>
            <div className="actions" role="group" aria-label={t("readMessage")}>
              {["deadline", "destination"].map((k) => (
                <button
                  key={k}
                  aria-pressed={sign === k}
                  className="filter-chip"
                  onClick={() => setSign(k)}
                >
                  {t(k)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
      <RadarSection />
      <section className="resource-band">
        <div className="editorial-inner">
          {(
            [
              [Landmark, "services", "serviceIntro", "/services"],
              [LifeBuoy, "emergencyTitle", "emergencyDesc", "/emergency"],
            ] as const
          ).map(([Icon, key, desc, to]) => (
            <Link key={key} to={to}>
              <Icon size={30} />
              <h2>{t(key)}</h2>
              <p>{t(desc)}</p>
              <ArrowRight size={22} />
            </Link>
          ))}
        </div>
      </section>
      <section className="faq-band">
        <div className="editorial-inner">
          <h2>{t("faq")}</h2>
          <div>
            {[
              ["privacyTitle", "privacyHint"],
              ["outcomes", "aboutLimits"],
              ["homeLanguages", "homeLanguagesBody"],
            ].map(([q, a]) => (
              <Disclosure key={q} title={t(q)}>
                <p>{t(a)}</p>
              </Disclosure>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

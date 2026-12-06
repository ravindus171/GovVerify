import { useTranslation } from "react-i18next";
import {
  Globe2,
  BookOpenCheck,
  ShieldCheck,
  CircleHelp,
  ScanLine,
} from "lucide-react";
import { VerificationComposer } from "../../features/input/VerificationComposer";

export function HeroSection() {
  const { t } = useTranslation();
  return (
    <>
      <section className="home-hero">
        <div className="hero-layout">
          <div className="hero-copy">
            <span className="hero-label">
              <ScanLine size={18} />
              {t("heroTag")}
            </span>
            <h1>
              {t("hero1")} <em>{t("hero2")}</em>
            </h1>
            <p>{t("heroBody")}</p>
            <VerificationComposer />
          </div>
          <figure className="hero-photo">
            <img
              src={import.meta.env.BASE_URL + "checking-together.jpg"}
              width="1122"
              height="1402"
              fetchPriority="high"
              alt={t("photoAlt")}
            />
            <figcaption>
              <span className="example-icon">
                <CircleHelp size={24} />
              </span>
              <div>
                <small>{t("exampleResult")}</small>
                <strong>{t("unverified")}</strong>
                <p>{t("exampleFinding")}</p>
              </div>
            </figcaption>
          </figure>
        </div>
      </section>
      <div className="trust-band">
        <div>
          {(
            [
              [ShieldCheck, "projectAffiliation"],
              [Globe2, "homeLanguages"],
              [BookOpenCheck, "homeEvidence"],
            ] as const
          ).map(([Icon, key]) => (
            <span key={key}>
              <Icon size={21} />
              {t(key)}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}

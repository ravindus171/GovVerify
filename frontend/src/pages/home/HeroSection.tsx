import { useTranslation } from "react-i18next";
import {
  Globe2,
  BookOpenCheck,
  CircleCheck,
  ScanLine,
} from "lucide-react";
import { VerificationComposer } from "../../features/input/VerificationComposer";
import heroImage from "../../assets/images/checking-together.webp";
import { Link } from "react-router-dom";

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
            <VerificationComposer variant="compact" />
            <Link to="/emergency" className="mt-4 inline-flex min-h-11 items-center text-white underline focus-visible:outline-3 focus-visible:outline-white">{t("emergencyTitle")}</Link>
          </div>
          <figure className="hero-photo">
            <img
              src={heroImage}
              width="900"
              height="1125"
              fetchPriority="high"
              alt={t("photoAlt")}
            />
          </figure>
        </div>
      </section>
      <div className="trust-band">
        <div>
          {(
            [
              [CircleCheck, "projectAffiliation"],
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

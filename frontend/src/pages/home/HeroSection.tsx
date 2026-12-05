import { useTranslation } from "react-i18next";
import { VerificationComposer } from "../../features/input/VerificationComposer";
import { CinematicField } from "./CinematicField";

export function HeroSection() {
  const { t } = useTranslation();
  return (
    <section className="home-hero" aria-labelledby="hero-heading">
      <CinematicField />
      <div className="hero-layout">
        <header className="hero-content">
          <h1 id="hero-heading">
            {t("hero1")}
            {t("hero2")}
          </h1>
          <p>{t("heroBody")}</p>
        </header>
        <VerificationComposer />
      </div>
    </section>
  );
}

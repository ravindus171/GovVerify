import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HomeSection } from "./HomeSection";
import { ArrowUpRight, LifeBuoy } from "lucide-react";
import { Button } from "../../components/ui/button";

export function EmergencyHelpSection() {
  const { t } = useTranslation();
  return (
    <HomeSection
      className="home-emergency"
      contentClassName="emergency-layout"
      aria-labelledby="emergency-heading"
    >
      <div>
        <h2 id="emergency-heading">{t("homeEmergencyTitle")}</h2>
        <p>{t("homeEmergencyBody")}</p>
      </div>
      <Button asChild variant="outline">
        <Link to="/emergency">
          <LifeBuoy size={16} aria-hidden="true" /> {t("getHelp")}
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </Button>
    </HomeSection>
  );
}

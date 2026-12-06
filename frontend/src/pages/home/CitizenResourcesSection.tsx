import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HomeSection } from "./HomeSection";
import { CurvedMesh } from "./CinematicField";
import {
  BookOpenCheck,
  ChevronRight,
  Landmark,
  ListChecks,
} from "lucide-react";

export function CitizenResourcesSection() {
  const { t } = useTranslation();
  return (
    <HomeSection
      className="home-resources"
      contentClassName="resource-layout"
      aria-labelledby="resources-heading"
    >
      <CurvedMesh className="resource-mesh" />
      <div className="resources-intro">
        <h2 id="resources-heading">{t("citizenResources")}</h2>
        <p>{t("homeResourcesIntro")}</p>
        <Link className="text-link" to="/services">
          {t("browseServices")}
          <ChevronRight size={16} />
        </Link>
      </div>
      <nav className="resource-pathways" aria-label={t("citizenResources")}>
        {(
          [
            ["/services", "services", "homeDirectoryBody", Landmark],
            [
              "/services",
              "homeProcedures",
              "homeProceduresBody",
              BookOpenCheck,
            ],
            ["/services", "channels", "homeChannelsBody", ListChecks],
          ] as const
        ).map(([to, key, body, Icon]) => (
          <Link key={key} to={to}>
            <Icon size={23} strokeWidth={1.5} />
            <span>
              <strong>{t(key)}</strong>
              <small>{t(body)}</small>
            </span>
            <ChevronRight size={17} />
          </Link>
        ))}
      </nav>
    </HomeSection>
  );
}

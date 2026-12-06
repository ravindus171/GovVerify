import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cases } from "../api/fixtures";
export default function DevScenarios() {
  const { t } = useTranslation();
  return (
    <section className="dev-cases">
      <h1>{t("selectExample")}</h1>
      <ul>
        {cases.map(([id]) => (
          <li key={id}>
            <Link to="/" state={{ devScenario: id, format: "text" }}>
              {t(id)}
            </Link>
          </li>
        ))}
        {(["url", "image"] as const).map((format) => (
          <li key={format}>
            <Link to="/" state={{ devScenario: "traffic", format }}>
              {t(format === "url" ? "urlDemo" : "imageDemo")}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

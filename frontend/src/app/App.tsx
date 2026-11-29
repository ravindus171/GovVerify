import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  Globe2,
  Landmark,
  LifeBuoy,
  Menu,
  ScanLine,
  X,
} from "lucide-react";
import Home from "../pages/Home";

import { SessionContext, type TemporarySession } from "./session";
import { DemoLabel, ErrorBox, Loading } from "../components/common";
import { api, configured, demo } from "../api";
const Investigation = lazy(() => import("../pages/Investigation"));
const Services = lazy(() =>
  import("../pages/Services").then((m) => ({ default: m.Services })),
);
const Service = lazy(() =>
  import("../pages/Services").then((m) => ({ default: m.Service })),
);
const About = lazy(() =>
  import("../pages/Info").then((m) => ({ default: m.About })),
);
const Emergency = lazy(() =>
  import("../pages/Info").then((m) => ({ default: m.Emergency })),
);
const NotFound = lazy(() =>
  import("../pages/Info").then((m) => ({ default: m.NotFound })),
);
const DevScenarios =
  import.meta.env.DEV && demo
    ? lazy(() => import("../pages/DevScenarios"))
    : null;
function Brand() {
  return (
    <Link to="/" className="brand" aria-label="GovVerify">
      <img src="/shield.svg" width="34" height="38" alt="" />
      <span>
        Gov<span>Verify</span>
      </span>
    </Link>
  );
}
function Header() {
  const { t, i18n } = useTranslation(),
    [open, setOpen] = useState(false),
    loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <nav
          id="navigation"
          aria-label={t("menu")}
          className={open ? "nav open" : "nav"}
        >
          {(
            [
              ["/", "verify", ScanLine],
              ["/services", "services", Landmark],
              ["/emergency", "emergency", LifeBuoy],
            ] as const
          ).map(([to, key, Icon]) => (
            <NavLink
              key={key}
              to={to}
              end={to === "/"}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                isActive ||
                (to === "/" && loc.pathname.startsWith("/investigation/"))
                  ? "active"
                  : ""
              }
            >
              <Icon size={16} />
              {t(key)}
            </NavLink>
          ))}
        </nav>
        <div className="header-tools">
          {configured && <DemoLabel />}
          <label className="language">
            <Globe2 size={16} />
            <select
              aria-label={t("language")}
              value={i18n.language}
              onChange={(e) => void i18n.changeLanguage(e.target.value)}
            >
              <option value="en">English</option>
              <option value="si">සිංහල</option>
              <option value="ta">தமிழ்</option>
            </select>
            <ChevronDown size={13} />
          </label>
          <button
            className="nav-toggle icon-button"
            aria-label={t("menu")}
            aria-controls="navigation"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}
export default function App() {
  const { t } = useTranslation(),
    loc = useLocation();
  const [active, setActive] = useState<TemporarySession | null>(null);
  const main = useRef<HTMLElement>(null),
    previous = useRef(loc.pathname + loc.hash);
  const sessionPath = useRef(loc.pathname);
  useEffect(() => {
    if (sessionPath.current === loc.pathname) return;
    sessionPath.current = loc.pathname;
    const reviewingGuide =
      loc.pathname === "/emergency" ||
      loc.pathname === "/services" ||
      loc.pathname.startsWith("/services/");
    if (
      active &&
      !reviewingGuide &&
      loc.pathname !== "/investigation/" + active.initial.id
    ) {
      api.release(active.initial.id);
      setActive(null);
    }
  }, [active, loc.pathname]);
  useEffect(() => {
    const key = loc.pathname + loc.hash;
    if (previous.current !== key) {
      previous.current = key;
      main.current?.focus({ preventScroll: true });
      if (loc.hash) {
        document.getElementById(loc.hash.slice(1))?.scrollIntoView();
      } else window.scrollTo(0, 0);
    }
  }, [loc.pathname, loc.hash]);
  useEffect(() => {
    const key = loc.pathname.startsWith("/investigation/")
      ? "workspace"
      : loc.pathname.startsWith("/services")
        ? "services"
        : loc.pathname === "/emergency"
          ? "emergency"
          : loc.pathname === "/about"
            ? "about"
            : "verify";
    document.title = t(key) + " | GovVerify";
  }, [loc.pathname, t]);
  return (
    <SessionContext.Provider value={{ active, setActive }}>
      <a className="skip" href="#content">
        {t("main")}
      </a>
      <Header />
      <main className="shell" id="content" tabIndex={-1} ref={main}>
        {active &&
          (loc.pathname.startsWith("/services") ||
            loc.pathname === "/emergency") && (
            <Link
              className="text-link back"
              to={"/investigation/" + active.initial.id}
            >
              <ScanLine size={16} />
              {t("workspace")}
            </Link>
          )}
        {configured ? (
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/investigation/:id" element={<Investigation />} />
              <Route path="/services" element={<Services />} />
              <Route path="/services/:id" element={<Service />} />
              <Route path="/emergency" element={<Emergency />} />
              <Route path="/about" element={<About />} />
              {DevScenarios && (
                <Route path="/__dev/scenarios" element={<DevScenarios />} />
              )}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        ) : (
          <ErrorBox code="notConfigured" />
        )}
      </main>
      <footer>
        <div className="footer-inner">
          <div>
            <Brand />
            <p>{t("independent")}</p>
          </div>
          <nav aria-label={t("about")}>
            {[
              ["/about", "about"],
              ["/about#methodology", "method"],
              ["/about#privacy", "privacy"],
              ["/about#limitations", "limits"],
              ["/emergency", "emergency"],
            ].map(([url, k]) => (
              <Link to={url} key={k}>
                {t(k)}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </SessionContext.Provider>
  );
}

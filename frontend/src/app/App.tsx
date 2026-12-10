import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronDown, Globe2, Menu, ScanLine, X } from "lucide-react";
import Home from "../pages/Home";
import Alerts from "../pages/Alerts";

import { SessionContext, type TemporarySession } from "./session";
import { ErrorBox, Loading } from "../components/common";
import { api, configured, demo } from "../api";
import { Brand } from "../components/Brand";
const Verify = lazy(() => import("../pages/Verify"));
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
function Header() {
  const { t, i18n } = useTranslation(),
    [open, setOpen] = useState(false),
    loc = useLocation();
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const root = document.documentElement;
    const measure = () => {
      root.style.setProperty(
        "--site-header-height",
        `${element.getBoundingClientRect().height}px`,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element, { box: "border-box" });
    return () => {
      observer.disconnect();
      root.style.removeProperty("--site-header-height");
    };
  }, []);
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    if (open)
      header.current?.querySelector<HTMLAnchorElement>("nav a")?.focus({
        preventScroll: true,
      });
  }, [open]);
  return (
    <header className="site-header" ref={header}>
      <div className="header-inner grid-cols-[auto_1fr_auto_auto] max-[960px]:grid-cols-[minmax(0,1fr)_auto] max-[960px]:pb-2">
        <Brand tone="light" />
        <nav
          id="navigation"
          aria-label={t("menu")}
          className={open ? "nav open" : "nav"}
          onKeyDown={(event) => {
            if (open && event.key === "Escape") {
              setOpen(false);
              menuButton.current?.focus();
            }
          }}
        >
          {(
            [
              ["/verify", "navVerify"],
              ["/alerts", "alerts"],
              ["/services", "navServices"],
            ] as const
          ).map(([to, key]) => (
            <NavLink
              key={key}
              to={to}
              end={to === "/verify"}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                isActive ||
                (to === "/verify" &&
                  loc.pathname.startsWith("/investigation/"))
                  ? "active"
                  : ""
              }
            >
              {t(key)}
            </NavLink>
          ))}
        </nav>
        <Link to="/emergency" className="btn btn-outline inline-flex min-h-11 items-center justify-center rounded-full border border-line-strong bg-transparent px-4 text-sm font-semibold text-white no-underline max-[960px]:col-span-2 max-[960px]:row-start-2 max-[960px]:justify-self-end">
          {t("emergencyTitle")}
        </Link>
        <div className="header-tools max-[960px]:col-start-2 max-[960px]:row-start-1">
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
            ref={menuButton}
            type="button"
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
  const { t, i18n } = useTranslation(),
    loc = useLocation();
  const [active, setActive] = useState<TemporarySession | null>(null);
  const main = useRef<HTMLElement>(null),
    previous = useRef(loc.pathname + loc.hash);
  const sessionPath = useRef(loc.pathname);
  useEffect(() => {
    if (sessionPath.current === loc.pathname) return;
    sessionPath.current = loc.pathname;
    const reviewingGuide =
      loc.pathname === "/about" ||
      loc.pathname === "/alerts" ||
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
        : loc.pathname === "/alerts"
          ? "alerts"
          : loc.pathname === "/emergency"
            ? "emergency"
            : loc.pathname === "/about"
              ? "about"
              : "verify";
    document.title = t(key) + " | sentriq";
  }, [loc.pathname, t]);
  return (
    <SessionContext.Provider value={{ active, setActive }}>
      <a className="skip" href="#content">
        {t("main")}
      </a>
      <Header />
      {demo && <div className="bg-cream px-4 py-2 text-center text-sm text-ink"><Link className="text-ink underline" to="/about#methodology">{t("demoNote")}</Link></div>}
      <main
        className={loc.pathname === "/" ? "shell home-shell" : "shell"}
        id="content"
        tabIndex={-1}
        ref={main}
      >
        {active &&
          (loc.pathname.startsWith("/services") ||
            loc.pathname === "/alerts" ||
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
              <Route path="/verify" element={<Verify />} />
              <Route path="/alerts" element={<Alerts />} />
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
      <footer className="civic-footer">
        <div className="footer-inner">
          <div className="footer-identity">
            <Brand tone="light" />
            <p>{t("footerIndependence")}</p>
          </div>
          {(
            [
              [
                "explore",
                [
                  ["/verify", "navVerify"],
                  ["/alerts", "alerts"],
                  ["/services", "navServices"],
                ],
              ],
              [
                "citizenResources",
                [
                  ["/emergency", "emergency"],
                  ["/emergency#contacts", "reporting"],
                ],
              ],
              [
                "transparency",
                [
                  ["/about", "about"],
                  ["/about#methodology", "method"],
                ],
              ],
            ] as const
          ).map(([heading, links]) => (
            <nav key={heading} aria-label={t(heading)}>
              <h2>{t(heading)}</h2>
              {links.map(([to, key]) => (
                <Link key={key} to={to}>
                  {t(key)}
                </Link>
              ))}
            </nav>
          ))}
        </div>
        <div className="footer-bottom">
          <div className="footer-languages" aria-label={t("language")}>
            {([['en', 'English'], ['si', 'සිංහල'], ['ta', 'தமிழ்']] as const).map(([code, label]) => (
              <button key={code} type="button" lang={code} aria-pressed={i18n.language === code} onClick={() => void i18n.changeLanguage(code)}>{label}</button>
            ))}
          </div>
          <span>{t("legalCopyright", { year: new Date().getFullYear() })}</span>
          <nav aria-label={t("legalNavigation")}>
            <Link to="/about#privacy">{t("privacyPolicy")}</Link>
            <Link to="/about#terms">{t("termsOfService")}</Link>
            <Link to="/about#limitations">{t("disclaimerLimitations")}</Link>
          </nav>
        </div>
      </footer>
    </SessionContext.Provider>
  );
}

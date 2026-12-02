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
import {
  ChevronDown,
  Globe2,
  Menu,
  Moon,
  Pause,
  Play,
  ScanLine,
  Sun,
  X,
} from "lucide-react";
import Home from "../pages/Home";

import { SessionContext, type TemporarySession } from "./session";
import { ErrorBox, Loading } from "../components/common";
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
      <span>GovVerify</span>
    </Link>
  );
}
function MotionToggle() {
  const { t } = useTranslation();
  const root = document.documentElement;
  const [paused, setPaused] = useState(root.dataset.motion === "paused");
  const Icon = paused ? Play : Pause;
  return (
    <button
      type="button"
      className="motion-toggle text-action"
      onClick={() => {
        const value = paused ? "auto" : "paused";
        root.dataset.motion = value;
        setPaused(!paused);
        try {
          localStorage.setItem("govverify.motion", value);
        } catch {
          // The choice still applies until the page is reloaded.
        }
      }}
    >
      <Icon size={14} aria-hidden="true" />
      {t(paused ? "resumeMotion" : "pauseMotion")}
    </button>
  );
}
function ThemeToggle() {
  const { t } = useTranslation();
  const [light, setLight] = useState(
    () => document.documentElement.dataset.theme === "light",
  );
  const label = t(light ? "switchToDark" : "switchToLight");
  const Icon = light ? Moon : Sun;

  function toggle() {
    const root = document.documentElement;
    const theme = light ? "dark" : "light";
    root.dataset.theme = theme;
    setLight(theme === "light");
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", getComputedStyle(root).backgroundColor);
    try {
      localStorage.setItem("govverify.theme", theme);
    } catch {
      // The theme still applies for the current page.
    }
  }

  return (
    <button
      type="button"
      className="theme-toggle icon-button"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
}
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
      <div className="header-inner">
        <Brand />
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
              ["/", "verify"],
              ["/services", "services"],
              ["/emergency", "emergency"],
            ] as const
          ).map(([to, key]) => (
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
              {t(key)}
            </NavLink>
          ))}
        </nav>
        <div className="header-tools">
          <ThemeToggle />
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
      <main
        className={loc.pathname === "/" ? "shell home-shell" : "shell"}
        id="content"
        tabIndex={-1}
        ref={main}
      >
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
      <footer className="civic-footer">
        <div className="footer-inner">
          <div className="footer-identity">
            <Brand />
            <p>{t("footerIndependence")}</p>
            <MotionToggle />
          </div>
          <nav aria-label={t("citizenResources")}>
            <h2>{t("citizenResources")}</h2>
            <Link to="/">{t("verify")}</Link>
            <Link to="/services">{t("services")}</Link>
            <Link to="/emergency">{t("emergency")}</Link>
          </nav>
          <nav aria-label={t("about")}>
            <h2>{t("about")}</h2>
            {[
              ["/about", "about"],
              ["/about#methodology", "method"],
              ["/about#independence", "projectAffiliation"],
            ].map(([url, k]) => (
              <Link to={url} key={k}>
                {t(k)}
              </Link>
            ))}
          </nav>
          <nav aria-label={t("emergencyContacts")}>
            <h2>{t("emergencyContacts")}</h2>
            <div className="footer-contact">
              <a
                href="https://cert.gov.lk/report_incident"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("certContact")}
              </a>
              <a href="tel:101" aria-label={t("certContact") + " 101"}>
                101
              </a>
            </div>
            <div className="footer-contact">
              <a
                href="https://www.police.lk/wp-content/uploads/2026/01/Media-on-2026.01.18-at-1710-_compressed.pdf#page=3"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("policeContact")}
              </a>
              <a
                href="tel:+94112300638"
                aria-label={t("policeContact") + " 011 230 0638"}
              >
                011 230 0638
              </a>
            </div>
          </nav>
        </div>
        <div className="footer-bottom">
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

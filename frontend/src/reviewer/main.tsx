import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/noto-sans-sinhala/sinhala-400.css";
import "@fontsource/noto-sans-tamil/tamil-400.css";
import "../i18n";
import "../styles.css";
import "../styles/civic.css";
import "./reviewer.css";
import ReviewPortal from "./ReviewPortal";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ReviewPortal />
  </StrictMode>,
);

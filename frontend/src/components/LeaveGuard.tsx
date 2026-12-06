import { useEffect, type RefObject } from "react";
import { useBlocker } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Overlay } from "./Overlay";
import { Button } from "./ui/button";

export function LeaveGuard({
  dirty,
  submitted,
}: {
  dirty: boolean;
  submitted?: RefObject<boolean>;
}) {
  const { t } = useTranslation();
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      !submitted?.current &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => {
      if (!submitted?.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    addEventListener("beforeunload", unload);
    return () => removeEventListener("beforeunload", unload);
  }, [dirty, submitted]);
  return blocker.state === "blocked" ? (
    <Overlay title={t("discardTitle")} onClose={blocker.reset}>
      <p>{t("discardBody")}</p>
      <div className="actions">
        <Button variant="outline" onClick={blocker.reset}>
          {t("cancel")}
        </Button>
        <Button onClick={blocker.proceed}>{t("leave")}</Button>
      </div>
    </Overlay>
  ) : null;
}

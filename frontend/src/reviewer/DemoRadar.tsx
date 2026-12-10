import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { demoAction, demoStatus, type DemoStatus } from "../api/campaigns";
import { ErrorBox, errorKey } from "../components/common";
import { Button } from "../components/ui/button";
import { Overlay } from "../components/Overlay";
import type { ReviewerToken } from "../api/transport";

export function DemoRadar({ token, onChanged, onUnauthorized }: { token: ReviewerToken; onChanged: () => void; onUnauthorized: () => void }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"seed" | "reset" | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const load = useCallback(async (action?: "seed" | "reset") => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const next = action ? await demoAction(action, token, controller.signal) : await demoStatus(token, controller.signal);
      if (!controller.signal.aborted) {
        setStatus(next);
        setConfirm(null);
        if (action === "reset" || (status?.run.state === "running" && next.run.state !== "running")) onChanged();
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        const key = errorKey(e);
        if (key === "accessDenied") onUnauthorized();
        else setError(key);
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [token, onChanged, onUnauthorized, status?.run.state]);
  useEffect(() => {
    if (status?.run.state !== "running" || error) return;
    const timer = setTimeout(() => void load(), 5000);
    return () => clearTimeout(timer);
  }, [status, error, load]);
  return (
    <section className="panel stack demo-radar" aria-labelledby="demo-radar-title">
      <h2 id="demo-radar-title">{t("demoRadar")}</h2>
      <p>{t("demoRadarHelp")}</p>
      <div className="actions">
        <Button variant="outline" disabled={busy} onClick={() => void load()}>{t("reviewRefresh")}</Button>
        <Button variant="outline" disabled={busy || status?.run.state === "running"} onClick={() => setConfirm("seed")}>{t("demoSeed")}</Button>
        <Button variant="outline" disabled={busy || status?.run.state === "running"} onClick={() => setConfirm("reset")}>{t("demoReset")}</Button>
      </div>
      {status && <p role="status">{t("demoRun_" + status.run.state)} · {status.run.processed}/{status.run.total} · {t("demoCases")}: {status.store.cases} · {t("campaigns")}: {status.store.campaigns}</p>}
      {error && <ErrorBox code={error} />}
      {confirm && <Overlay title={t(confirm === "seed" ? "demoSeed" : "demoReset")} onClose={() => { if (!busy) setConfirm(null); }}>
        <p>{t(confirm === "seed" ? "demoSeedConfirm" : "demoResetConfirm")}</p>
        <div className="actions"><Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>{t("cancel")}</Button><Button disabled={busy} onClick={() => void load(confirm)}>{t(busy ? "loading" : confirm === "seed" ? "demoSeed" : "demoReset")}</Button></div>
      </Overlay>}
    </section>
  );
}

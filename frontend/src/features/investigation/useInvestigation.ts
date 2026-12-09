import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { api, demo } from "../../api";
import { useSession } from "../../app/session";
import { errorKey } from "../../components/common";
import type { ClarificationResponse, InvestigationSession } from "../../domain/models";
import { terminal } from "../../domain/safety";
import { locale } from "../../i18n";
import { reconcile } from "./reducer";

export function useInvestigation(id: string) {
  const { active } = useSession();
  const cache = active?.initial.id === id ? active.cache : null;
  const [initial] = useState(() => cache?.current ?? null);
  const [s, dispatch] = useReducer(reconcile, initial),
    [err, setErr] = useState(""),
    [stopped, setStopped] = useState(false),
    [attempt, setAttempt] = useState(0),
    [busy, setBusy] = useState(false);
  const latest = useRef(initial),
    ctrl = useRef<AbortController | null>(null),
    mutation = useRef<AbortController | null>(null);
  const accept = useCallback(
    (snap: InvestigationSession) => {
      latest.current = reconcile(latest.current, snap);
      if (cache) cache.current = latest.current;
      dispatch(snap);
    },
    [cache],
  );
  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    ctrl.current = c;
    async function watch() {
      try {
        const current =
          attempt === 0 && initial ? initial : await api.read(id, c.signal);
        if (c.signal.aborted) return;
        accept(current);
        const cursor = latest.current!;
        const replay = !demo && !cursor.events.length;
        if (
          replay ||
          (!terminal(cursor.status) && cursor.status !== "clarification")
        )
          await api.watch(
            id,
            cursor.revision,
            (next) => {
              if (
                !c.signal.aborted &&
                ((!terminal(cursor.status) &&
                  cursor.status !== "clarification") ||
                  next.status === cursor.status)
              )
                accept(next);
            },
            c.signal,
            cursor,
          );
      } catch (e) {
        if (!c.signal.aborted) setErr(errorKey(e));
      }
    }
    void watch();
    return () => c.abort();
  }, [accept, attempt, id, initial]);
  function retry() {
    setErr("");
    setStopped(false);
    setAttempt((n) => n + 1);
  }
  async function clarify(data: ClarificationResponse) {
    if (mutation.current) return;
    const c = new AbortController();
    mutation.current = c;
    setBusy(true);
    setErr("");
    try {
      const snap = await api.clarify(id, data, locale(), c.signal);
      if (!c.signal.aborted) {
        accept(snap);
        retry();
      }
    } catch (e) {
      if (!c.signal.aborted) setErr(errorKey(e));
    } finally {
      mutation.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  function stop() {
    ctrl.current?.abort();
    setStopped(true);
  }
  return { active, s, err, stopped, busy, stop, retry, clarify };
}

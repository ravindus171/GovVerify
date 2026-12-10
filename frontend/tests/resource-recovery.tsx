// Browser regression harness only; not an application entry or production data source.
// It simulates transport errors, then renders real backend service records.
import { useCallback, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useResource } from "../src/components/common";
import { httpApi } from "../src/api/http";
import { ApiError } from "../src/domain/models";
import "../src/i18n";

function Probe({ mode }: { mode: string }) {
  const calls = useRef(0);
  const available = useRef(false);
  const [attempts, setAttempts] = useState(0);
  const load = useCallback(
    async (signal: AbortSignal) => {
      calls.current++;
      setAttempts(calls.current);
      if (mode === "schema") throw new ApiError("badResponse");
      if (
        (mode === "persistent" && !available.current) ||
        (mode === "transient" && calls.current === 1)
      )
        throw new ApiError("networkFail");
      return httpApi.services("en", signal);
    },
    [mode],
  );
  const { data, error } = useResource(load);
  return (
    <section>
      <p>Attempts: {attempts}</p>
      <p role="status">
        {error ?? (data ? `Loaded ${data.length} live services` : "Loading")}
      </p>
      <button
        onClick={() => {
          available.current = true;
          window.dispatchEvent(new Event("focus"));
        }}
      >
        Backend available
      </button>
      <ul>
        {data?.map((service) => (
          <li key={service.id}>{service.title}</li>
        ))}
      </ul>
    </section>
  );
}
function Harness() {
  const [mode, setMode] = useState("transient");
  return (
    <main>
      <h1>Resource recovery regression harness</h1>
      <p>
        Test-only simulated errors; successful records come from the live
        backend.
      </p>
      {["transient", "schema", "persistent"].map((value) => (
        <button key={value} onClick={() => setMode(value)}>
          {value}
        </button>
      ))}
      <Probe key={mode} mode={mode} />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Harness />);

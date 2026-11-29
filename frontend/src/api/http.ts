import { z } from "zod";
import {
  ApiError,
  draftSchema,
  followSchema,
  guidanceSchema,
  serviceSchema,
  sessionSchema,
  type InvestigationSession,
  type Locale,
} from "../domain/models";
import { terminal } from "../domain/safety";
import { delay, type VerificationApi } from "./contract";
const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const path = (id: string, suffix: string) =>
  "/api/investigations/" + encodeURIComponent(id) + "/" + suffix;
const sessionDTO = z.object({ session: sessionSchema });
export function mapSession(value: unknown) {
  const parsed = sessionDTO.safeParse(value);
  if (!parsed.success) throw new ApiError("badResponse");
  return parsed.data.session;
}
async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
  body?: FormData | object,
  language?: Locale,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 15000);
  try {
    const json = body !== undefined && !(body instanceof FormData);
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(language ? { "Accept-Language": language } : {}),
        ...(json ? { "Content-Type": "application/json" } : {}),
        ...(body !== undefined ? { "X-GovVerify-Request": "1" } : {}),
      },
      body:
        body instanceof FormData
          ? body
          : body === undefined
            ? undefined
            : JSON.stringify(body),
    });
    if (!response.ok)
      throw new ApiError(
        response.status === 410
          ? "expired"
          : response.status === 404
            ? "notFound"
            : response.status === 501
              ? "unavailableFeature"
              : "networkFail",
      );
    const value: unknown = await response.json().catch(() => {
      throw new ApiError("badResponse");
    });
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new ApiError("badResponse");
    return parsed.data;
  } catch (err) {
    if (signal.aborted) throw err;
    if (controller.signal.aborted) throw new ApiError("timeout");
    throw err instanceof ApiError ? err : new ApiError("networkFail");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
function stream(
  id: string,
  revision: number,
  update: (s: InvestigationSession) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let source: EventSource | undefined;
    let retries = 0;
    let reconnect: ReturnType<typeof setTimeout>;
    let latest = revision;
    const cleanup = () => {
      source?.close();
      clearTimeout(reconnect);
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    };
    const fail = (err: unknown) => {
      cleanup();
      reject(err);
    };
    const abort = () => fail(new DOMException("Aborted", "AbortError"));
    const timeout = setTimeout(() => fail(new ApiError("timeout")), 90000);
    signal.addEventListener("abort", abort, { once: true });
    function connect() {
      source = new EventSource(base + path(id, "events") + "?after=" + latest, {
        withCredentials: true,
      });
      source.onmessage = (e) => {
        try {
          const s = mapSession(JSON.parse(e.data));
          if (s.id !== id) throw new ApiError("badResponse");
          if (s.revision <= latest) return;
          latest = s.revision;
          update(s);
          if (terminal(s.status) || s.status === "clarification") {
            cleanup();
            resolve();
          }
        } catch {
          fail(new ApiError("badResponse"));
        }
      };
      source.onerror = () => {
        source?.close();
        if (++retries > 2) {
          fail(new ApiError("networkFail"));
          return;
        }
        reconnect = setTimeout(connect, retries * 600);
      };
    }
    connect();
  });
}
export const httpApi: VerificationApi = {
  health(signal) {
    return request(
      "/api/health",
      z.object({ status: z.enum(["ok", "degraded"]) }),
      signal,
    );
  },
  async create(input, language, _fixture, signal) {
    let body: FormData | object;
    if (input.kind === "image") {
      const f = new FormData();
      f.append("image", input.file, "reviewed.png");
      f.append("preferred_language", language);
      f.append("kind", "image");
      body = f;
    } else {
      body = {
        kind: input.kind,
        content: input.value,
        preferred_language: language,
      };
    }
    return (
      await request("/api/investigate", sessionDTO, signal, body, language)
    ).session;
  },
  async read(id, signal) {
    const s = (await request(path(id, "result"), sessionDTO, signal)).session;
    if (s.id !== id) throw new ApiError("badResponse");
    return s;
  },
  async watch(id, revision, update, signal) {
    if (import.meta.env.VITE_API_SSE === "true")
      return stream(id, revision, update, signal);
    for (let i = 0; i < 40; i++) {
      await delay(1500, signal);
      const s = await this.read(id, signal);
      if (s.revision <= revision) continue;
      revision = s.revision;
      update(s);
      if (terminal(s.status) || s.status === "clarification") return;
    }
    throw new ApiError("timeout");
  },
  async clarify(id, data, language, signal) {
    const s = (
      await request(path(id, "clarify"), sessionDTO, signal, {
        question_id: data.questionId,
        answer: data.answer,
        corrections: data.corrections,
        preferred_language: language,
      })
    ).session;
    if (s.id !== id) throw new ApiError("badResponse");
    return s;
  },
  follow(id, question, language, signal) {
    return request(path(id, "follow-up"), followSchema, signal, {
      question,
      preferred_language: language,
    });
  },
  draft(id, kind, language, signal) {
    return request("/api/report-draft", draftSchema, signal, {
      investigation_id: id,
      kind,
      preferred_language: language,
    });
  },
  async services(language, signal) {
    return (
      await request(
        "/api/services",
        z.object({ services: z.array(serviceSchema) }),
        signal,
        undefined,
        language,
      )
    ).services;
  },
  service(id, language, signal) {
    return request(
      "/api/services/" + encodeURIComponent(id),
      serviceSchema,
      signal,
      undefined,
      language,
    );
  },
  guidance(scenario, language, signal) {
    return request(
      "/api/guidance?scenario=" + encodeURIComponent(scenario),
      guidanceSchema,
      signal,
      undefined,
      language,
    );
  },
  release() {
    /* Temporary state is held by the consumer. No server cancellation endpoint is assumed. */
  },
};

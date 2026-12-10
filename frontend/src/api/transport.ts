import { z } from "zod";
import { ApiError } from "../domain/models";

export const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(
  /\/$/,
  "",
);
export type ReviewerToken = () => Promise<string>;
export async function request<S extends z.ZodType>(
  path: string,
  schema: S,
  signal: AbortSignal,
  body?: FormData | object,
  token?: ReviewerToken,
): Promise<z.output<S>> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort", abort, { once: true });
  // A helper answer can wait in the backend's Gemini pacing queue.
  const timer = setTimeout(abort, path.endsWith("/follow-up") ? 120000 : 20000);
  try {
    // Token refresh can stall before fetch starts. Bound it by the same
    // cancellation/deadline as the HTTP request and remove the listener on settle.
    let tokenAbort: () => void = () => {};
    const idToken = token
      ? await new Promise<string>((resolve, reject) => {
          const cancelled = () =>
            reject(new DOMException("Aborted", "AbortError"));
          tokenAbort = cancelled;
          controller.signal.addEventListener("abort", cancelled, {
            once: true,
          });
          if (controller.signal.aborted) cancelled();
          else void token().then(resolve, reject);
        }).finally(() =>
          controller.signal.removeEventListener("abort", tokenAbort),
        )
      : undefined;
    const json = body !== undefined && !(body instanceof FormData);
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(json ? { "Content-Type": "application/json" } : {}),
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body:
        body instanceof FormData
          ? body
          : json
            ? JSON.stringify(body)
            : undefined,
    });
    if (!response.ok) {
      const errors: Record<number, string> = {
        401: "accessDenied",
        403: "accessDenied",
        404: "notFound",
        409: "stateChanged",
        410: "expired",
        413: "tooLarge",
        415: "invalidImage",
        422: "invalidInput",
        429: "rateLimit",
        503: "networkFail",
      };
      throw new ApiError(errors[response.status] ?? "networkFail");
    }
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) throw new ApiError("badResponse");
    return parsed.data;
  } catch (error) {
    if (signal.aborted) throw error;
    if (controller.signal.aborted) throw new ApiError("timeout");
    if (typeof navigator !== "undefined" && navigator.onLine === false)
      throw new ApiError("offline");
    throw error instanceof ApiError
      ? error
      : new ApiError(
          error instanceof SyntaxError ? "badResponse" : "networkFail",
        );
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

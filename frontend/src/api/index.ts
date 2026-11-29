import { httpApi } from "./http";
import { mockApi } from "./mock";
export const mode =
  import.meta.env.VITE_API_MODE ?? (import.meta.env.DEV ? "mock" : "");
export const configured = mode === "mock" || mode === "real";
export const demo = mode === "mock";
export const api = demo ? mockApi : httpApi;

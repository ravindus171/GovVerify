import { z } from "zod";
import { ApiError } from "../domain/models";
import type { VerificationApi } from "./contract";
import { charLimit, imageMB } from "../domain/safety";
import { created, initial, path, read } from "./investigation";
import { watch } from "./investigationStream";
import { guidance, serviceDetail, services } from "./registry";
import { request } from "./transport";

export const httpApi: VerificationApi = {
  async health(signal) {
    const data = await request(
      "/api/health",
      z.object({
        status: z.enum(["ok", "degraded"]),
        gemini_key_set: z.boolean(),
        web_risk_key_set: z.boolean(),
        no_ai_fallback: z.boolean(),
      }),
      signal,
    );
    return {
      status: data.status,
      aiConfigured: data.gemini_key_set,
      riskConfigured: data.web_risk_key_set,
      basicFallback: data.no_ai_fallback,
    };
  },
  async create(input, lang, _fixture, signal) {
    if (
      (!input.value?.trim() && !input.file) ||
      Array.from(input.value ?? "").length > charLimit ||
      Array.from(input.serviceHint ?? "").length > 300 ||
      Array.from(input.citizenNote ?? "").length > 1000
    )
      throw new ApiError("invalidInput");
    if (input.file) {
      if (input.file.size > imageMB * 1024 * 1024)
        throw new ApiError("tooLarge");
      if (
        !input.file.size ||
        !["image/png", "image/jpeg", "image/webp"].includes(input.file.type)
      )
        throw new ApiError("invalidImage");
    }
    const body = new FormData();
    if (input.value) body.set("text", input.value);
    if (input.file) body.set("image", input.file, "reviewed.png");
    body.set("mode", input.mode ?? "fast");
    body.set("language", lang);
    if (input.serviceHint) body.set("service_hint", input.serviceHint);
    if (input.citizenNote) body.set("citizen_note", input.citizenNote);
    return initial(
      (await request("/api/investigate", created, signal, body)).id,
    );
  },
  read,
  watch,
  async clarify(id, data, _lang, signal) {
    if (!data.answer?.trim() || Array.from(data.answer.trim()).length > 300)
      throw new ApiError("clearQuestion");
    const next = await request(path(id, "clarify"), created, signal, {
      answer: data.answer.trim(),
    });
    if (next.id !== id) throw new ApiError("badResponse");
    return initial(id);
  },
  async follow(id, question, lang, signal) {
    if (!question.trim() || Array.from(question).length > 1000)
      throw new ApiError("invalidInput");
    const data = await request(
      path(id, "follow-up"),
      z.object({ answer: z.string() }),
      signal,
      { question, language: lang },
    );
    return { text: data.answer, references: [] };
  },
  async draft(id, kind, _lang, signal) {
    if (kind !== "report") throw new ApiError("unavailableFeature");
    const data = await request(
      "/api/report-draft",
      z.object({
        subject: z.string(),
        body: z.string(),
        note: z.string(),
        recipients: z.array(
          z.object({ name: z.string(), contact: z.string() }),
        ),
      }),
      signal,
      { investigation_id: id },
    );
    return { ...data, text: data.body, language: "en" };
  },
  services: (_lang, signal) => services(signal),
  service: (id, _lang, signal) => serviceDetail(id, signal),
  guidance: (scenario, _lang, signal) => guidance(scenario, signal),
  release() {
    /* The backend owns expiry. */
  },
};

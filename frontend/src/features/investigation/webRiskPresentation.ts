/** Map backend Web Risk outcomes to distinct citizen-facing labels. */
export function webRiskLabelKey(status: string): string {
  if (status === "known_threat") return "webRiskDetectedGeneric";
  if (status === "no_match") return "webRiskNoMatch";
  if (status === "skipped") return "webRiskNotApplicable";
  return "webRiskUnavailable";
}

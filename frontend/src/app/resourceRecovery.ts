// Only idempotent resource reads use this policy. Authentication, validation
// and schema errors require an explicit correction rather than automatic retry.
export function resourceRetryDelay(error: string, failures: number) {
  if (!["networkFail", "timeout", "offline"].includes(error)) return undefined;
  return [1000, 3000, 10000][failures];
}

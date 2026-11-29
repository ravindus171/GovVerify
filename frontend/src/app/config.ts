export function examplesAvailable(
  flag: string | undefined,
  development: boolean,
) {
  return flag === undefined ? development : flag === "true";
}
export const examplesEnabled = examplesAvailable(
  import.meta.env.VITE_ENABLE_EXAMPLES,
  import.meta.env.DEV,
);

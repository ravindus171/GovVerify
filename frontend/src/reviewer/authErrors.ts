/** Classify safe Firebase client error codes without displaying provider messages or credentials. */
export function reviewerSignInError(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String(error.code) : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return "reviewCredentialsFailed";
    case "auth/network-request-failed":
      return "reviewAuthNetwork";
    case "auth/too-many-requests":
      return "reviewAuthRateLimit";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid":
    case "auth/operation-not-allowed":
    case "auth/app-not-authorized":
    case "auth/unauthorized-domain":
      return "reviewAuthConfig";
    case "auth/user-disabled":
      return "reviewUserDisabled";
    default:
      return "reviewSignInFailed";
  }
}

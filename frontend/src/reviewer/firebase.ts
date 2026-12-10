import { getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

// Firebase web configuration is public. Authorization is enforced by the backend.
const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export function reviewerAuth() {
  if (Object.values(config).some((value) => !value)) return null;
  try {
    const app = getApps().find((item) => item.name === "govverify-reviewer") ??
      initializeApp(config, "govverify-reviewer");
    return getAuth(app);
  } catch {
    return null;
  }
}

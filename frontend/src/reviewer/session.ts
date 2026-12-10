import type { ReviewerToken } from "../api/transport";

type ReviewerUser = { getIdToken: () => Promise<string> };

/** Restore a Firebase session only after the backend has authorized it. */
export function watchReviewerSession<T>(
  observe: (onChange: (user: ReviewerUser | null) => void) => () => void,
  load: (user: ReviewerUser, token: ReviewerToken) => Promise<T>,
  events: {
    loading: () => void;
    signedOut: () => void;
    authorized: (token: ReviewerToken, data: T) => void;
    failed: (error: unknown) => void;
  },
  tokenFor: (user: ReviewerUser) => ReviewerToken = (user) => () => user.getIdToken(),
) {
  let active = true;
  let version = 0;
  const unsubscribe = observe((user) => {
    const current = ++version;
    if (!user) {
      if (active) events.signedOut();
      return;
    }
    events.loading();
    const token = tokenFor(user);
    void load(user, token).then(
      (data) => { if (active && current === version) events.authorized(token, data); },
      (error: unknown) => { if (active && current === version) events.failed(error); },
    );
  });
  return () => { active = false; unsubscribe(); };
}

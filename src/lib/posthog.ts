"use client";

import posthog from "posthog-js";

const hasPostHogKey = () =>
  typeof window !== "undefined" && Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY);

/** Identify the signed-in user in PostHog without failing if blocked. */
export function identifyPostHogUser(user: {
  id?: string | null;
  email?: string | null;
  name?: string | null;
  role?: string | null;
}) {
  if (!hasPostHogKey() || !user.id) return;
  try {
    posthog.identify(user.id, {
      ...(user.email ? { email: user.email } : {}),
      ...(user.name ? { name: user.name } : {}),
      ...(user.role ? { role: user.role } : {}),
    });
  } catch {
    // Analytics must never interrupt app behavior
  }
}

/** Capture a PostHog custom event safely. */
export function capturePostHogEvent(
  eventName: string,
  properties?: Record<string, unknown>,
) {
  if (!hasPostHogKey()) return;
  try {
    posthog.capture(eventName, properties);
  } catch {
    // Analytics must never interrupt app behavior
  }
}

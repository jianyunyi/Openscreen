import { flushSync } from "react-dom";

/**
 * Wraps a user-initiated UI state update in a same-document View Transition
 * when supported by Chromium and reduced motion is not preferred.
 * Falls back to a direct update in test environments or reduced-motion mode.
 */
export function runWithViewTransition(update: () => void): void {
	const canTransition =
		typeof document !== "undefined" &&
		typeof document.startViewTransition === "function" &&
		typeof window !== "undefined" &&
		!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

	if (!canTransition) {
		update();
		return;
	}

	document.startViewTransition(() => {
		flushSync(update);
	});
}

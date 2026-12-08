import { app } from "electron";

const TELEMETRY_CRASH_URL = "https://zhique.us.ci/api/telemetry/crash";

function sanitizeMessage(text: string): string {
	return text
		.replace(/[A-Za-z]:\\Users\\[^\\\s]+/g, "<USER_HOME>")
		.replace(/\/Users\/[^/\s]+/g, "<USER_HOME>")
		.replace(/\/home\/[^/\s]+/g, "<USER_HOME>")
		.slice(0, 500);
}

/**
 * Reports an anonymous crash or capture failure to the Worker telemetry endpoint.
 * Never throws and strips user home directory paths before sending.
 */
export async function reportCrashTelemetry(category: string, err: unknown): Promise<void> {
	try {
		if (!app.isPackaged && process.env.ZHIQUE_TELEMETRY_DEV !== "true") {
			return;
		}
		const message = err instanceof Error ? err.message : String(err || "Unknown error");
		const stack = err instanceof Error && err.stack ? err.stack : "";
		await fetch(TELEMETRY_CRASH_URL, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				appVersion: app.getVersion(),
				platform: process.platform,
				arch: process.arch,
				category: String(category || "crash").slice(0, 48),
				message: sanitizeMessage(message),
				stack: sanitizeMessage(stack).slice(0, 2000),
			}),
			signal: AbortSignal.timeout(4000),
		});
	} catch {
		// Telemetry must never crash or block the app
	}
}

export function registerCrashTelemetryHandlers(): void {
	process.on("uncaughtException", (err) => {
		void reportCrashTelemetry("uncaughtException", err);
	});
	process.on("unhandledRejection", (reason) => {
		void reportCrashTelemetry("unhandledRejection", reason);
	});
}

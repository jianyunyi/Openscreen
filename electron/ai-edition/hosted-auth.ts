import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const ZHIQUE_HOSTED_AI_BASE_URL = "https://zhique.us.ci/api/ai/v1";
export const ZHIQUE_HOSTED_DEFAULT_MODEL = "zhique-ai-auto";

const HOSTED_LICENSE_FILENAME = "hosted-license.json";
const HOSTED_FREE_ID_FILENAME = "hosted-free-id.txt";

let memoryLicenseKey: string | null = null;
let memoryFreeClientId: string | null = null;

export function isHostedOfficialCnBaseUrl(baseUrl?: string | null): boolean {
	if (!baseUrl || !baseUrl.trim()) return true;
	const normalized = baseUrl.trim().replace(/\/+$/, "");
	return (
		normalized === ZHIQUE_HOSTED_AI_BASE_URL ||
		normalized.startsWith("https://zhique.us.ci/api/ai") ||
		normalized.startsWith("https://maas.qianwenaiapi.com/")
	);
}

function normalizeLicenseKey(key: string | null | undefined): string | null {
	if (!key || typeof key !== "string") return null;
	const trimmed = key.trim();
	return trimmed.startsWith("ZQ1-") ? trimmed : null;
}

export function setHostedGatewayLicenseKey(
	key: string | null | undefined,
	userDataPath?: string,
): void {
	const normalized = normalizeLicenseKey(key);
	memoryLicenseKey = normalized;
	if (!userDataPath) return;
	try {
		mkdirSync(userDataPath, { recursive: true });
		const filePath = path.join(userDataPath, HOSTED_LICENSE_FILENAME);
		writeFileSync(
			filePath,
			JSON.stringify({ licenseKey: normalized, updatedAt: Date.now() }, null, 2),
			"utf8",
		);
	} catch {
		// Non-fatal; in-memory key remains available for this session.
	}
}

export function getStoredHostedLicenseKey(userDataPath?: string): string | null {
	if (memoryLicenseKey) return memoryLicenseKey;
	if (!userDataPath) return null;
	try {
		const filePath = path.join(userDataPath, HOSTED_LICENSE_FILENAME);
		if (!existsSync(filePath)) return null;
		const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
			licenseKey?: unknown;
		};
		const normalized = normalizeLicenseKey(
			typeof parsed.licenseKey === "string" ? parsed.licenseKey : null,
		);
		if (normalized) {
			memoryLicenseKey = normalized;
		}
		return normalized;
	} catch {
		return null;
	}
}

export function getOrCreateHostedFreeClientId(userDataPath?: string): string {
	if (memoryFreeClientId) return memoryFreeClientId;
	if (userDataPath) {
		try {
			const filePath = path.join(userDataPath, HOSTED_FREE_ID_FILENAME);
			if (existsSync(filePath)) {
				const existing = readFileSync(filePath, "utf8").trim();
				if (/^[a-zA-Z0-9_-]{16,64}$/.test(existing)) {
					memoryFreeClientId = existing;
					return existing;
				}
			}
			const generated = crypto.randomBytes(12).toString("hex");
			mkdirSync(userDataPath, { recursive: true });
			writeFileSync(filePath, generated, "utf8");
			memoryFreeClientId = generated;
			return generated;
		} catch {
			// Fall through to in-memory ID generation.
		}
	}
	memoryFreeClientId = crypto.randomBytes(12).toString("hex");
	return memoryFreeClientId;
}

export function getHostedGatewayToken(userDataPath?: string): string {
	const licenseKey = getStoredHostedLicenseKey(userDataPath);
	if (licenseKey) {
		return licenseKey;
	}
	return `ZQFREE-${getOrCreateHostedFreeClientId(userDataPath)}`;
}

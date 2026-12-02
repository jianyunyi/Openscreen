import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const ZHIQUE_HOSTED_AI_BASE_URL = "https://zhique.us.ci/api/ai/v1";
export const ZHIQUE_HOSTED_DEFAULT_MODEL = "zhique-ai-auto";

const HOSTED_LICENSE_FILENAME = "hosted-license.json";
const HOSTED_FREE_ID_FILENAME = "hosted-free-id.txt";
const HARDWARE_MACHINE_ID_FILENAME = "machine-id.txt";

let memoryLicenseKey: string | null = null;
let memoryFreeClientId: string | null = null;
let memoryHardwareMachineId: string | null = null;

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

function readOsMachineFingerprint(): string | null {
	try {
		if (process.platform === "win32") {
			const out = execFileSync(
				"reg.exe",
				["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"],
				{ encoding: "utf8", windowsHide: true, timeout: 1500 },
			);
			const match = out.match(/MachineGuid\s+REG_[A-Z_]+\s+([^\r\n]+)/i);
			const guid = match?.[1]?.trim();
			if (guid && guid.length >= 8) {
				return `win:${guid.toLowerCase()}`;
			}
		} else if (process.platform === "linux") {
			for (const candidate of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
				if (existsSync(candidate)) {
					const raw = readFileSync(candidate, "utf8").trim();
					if (raw.length >= 8) return `linux:${raw.toLowerCase()}`;
				}
			}
		} else if (process.platform === "darwin") {
			const out = execFileSync("ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], {
				encoding: "utf8",
				timeout: 1500,
			});
			const match = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
			const uuid = match?.[1]?.trim();
			if (uuid && uuid.length >= 8) {
				return `mac:${uuid.toLowerCase()}`;
			}
		}
	} catch {
		// Fall through to persistent userData + host fingerprint
	}
	return null;
}

/**
 * Derives a stable, non-localStorage-backed hardware machine ID (`zqm_<32hex>`)
 * so clearing renderer storage or reinstalling the app keeps the same device slot.
 */
export function getOrCreateHardwareMachineId(userDataPath?: string): string {
	if (memoryHardwareMachineId) return memoryHardwareMachineId;

	const osFingerprint = readOsMachineFingerprint();
	if (osFingerprint) {
		const digest = crypto
			.createHash("sha256")
			.update(`zhique-machine-v1:${osFingerprint}`)
			.digest("hex")
			.slice(0, 32);
		memoryHardwareMachineId = `zqm_${digest}`;
		return memoryHardwareMachineId;
	}

	if (userDataPath) {
		try {
			const filePath = path.join(userDataPath, HARDWARE_MACHINE_ID_FILENAME);
			if (existsSync(filePath)) {
				const existing = readFileSync(filePath, "utf8").trim();
				if (/^[A-Za-z0-9_-]{8,128}$/.test(existing)) {
					memoryHardwareMachineId = existing;
					return existing;
				}
			}
			const fallbackSeed = [
				os.hostname(),
				os.platform(),
				os.arch(),
				os.cpus()[0]?.model ?? "",
				crypto.randomBytes(8).toString("hex"),
			].join("|");
			const digest = crypto
				.createHash("sha256")
				.update(`zhique-machine-v1:${fallbackSeed}`)
				.digest("hex")
				.slice(0, 32);
			const generated = `zqm_${digest}`;
			mkdirSync(userDataPath, { recursive: true });
			writeFileSync(filePath, generated, "utf8");
			memoryHardwareMachineId = generated;
			return generated;
		} catch {
			// Fall through to deterministic host-based ID
		}
	}

	const hostSeed = `${os.hostname()}|${os.platform()}|${os.arch()}|${os.cpus()[0]?.model ?? ""}`;
	const digest = crypto
		.createHash("sha256")
		.update(`zhique-machine-v1:${hostSeed}`)
		.digest("hex")
		.slice(0, 32);
	memoryHardwareMachineId = `zqm_${digest}`;
	return memoryHardwareMachineId;
}

import { create } from "zustand";
import type { CompositorClipInput } from "@/native/contracts";
import type { SceneAnnotation, SceneDescription } from "@/native/sceneDescription";

export const BRAND_NAME = "纸雀";
export const BRAND_FULL_TITLE = "纸雀 · AI 智能录屏快剪";
export const BRAND_WATERMARK_TEXT = "纸雀 · 免费版";
export const FREE_DAILY_AI_LIMIT = 5;

const isVitestEnv = Boolean(
	typeof globalThis !== "undefined" &&
		("__vitest_worker__" in globalThis || (typeof process !== "undefined" && process.env?.VITEST)),
);

export function isFreeTierRestricted(isPro: boolean): boolean {
	return !isPro && !isVitestEnv;
}

/**
 * 32-byte raw Ed25519 public key (hex) matching the Cloudflare Worker signing secret.
 * Only the public key is shipped in the client; private key stays in Worker secret / offline.
 */
export const ED25519_PUBLIC_KEY_HEX =
	"f8f3be7c9950eab3ea24c3a601e93b89901e3ba88600274c82491e551d82779b";

let vitestOverridePublicKeyHex: string | null = null;

/** Vitest-only hook so UI/unit tests can exercise real WebCrypto Ed25519 without shipping any signing secret. */
export function setTestPublicKeyHexForVitest(hex: string | null): void {
	if (!isVitestEnv) return;
	vitestOverridePublicKeyHex = hex;
}

function activePublicKeyHex(explicit?: string): string {
	return (
		explicit ??
		(isVitestEnv && vitestOverridePublicKeyHex
			? vitestOverridePublicKeyHex
			: ED25519_PUBLIC_KEY_HEX)
	);
}

export const COMMERCIAL_API_BASE_URL = "https://zhique.us.ci";
export const LICENSE_TRIAL_URL = `${COMMERCIAL_API_BASE_URL}/#contact`;
/** Maximum offline usage window allowed after the last successful cloud check (7 days). */
export const OFFLINE_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

const LICENSE_STORAGE_KEY = "zhique.commercial.license.v1";
const AI_QUOTA_STORAGE_KEY = "zhique.commercial.aiQuota.v1";
const MACHINE_ID_STORAGE_KEY = "zhique.commercial.machineId.v1";

let cachedHardwareMachineId: string | null = null;

type OnlineVerifyResult = {
	checked: boolean;
	valid: boolean;
	status?: string;
	error?: string;
};

let vitestOnlineVerifierHook: ((licenseKey: string) => Promise<OnlineVerifyResult>) | null = null;

/** Vitest-only hook to simulate cloud verify responses (online pass, max_devices, offline). */
export function setTestOnlineVerifierForVitest(
	hook: ((licenseKey: string) => Promise<OnlineVerifyResult>) | null,
): void {
	if (!isVitestEnv) return;
	vitestOnlineVerifierHook = hook;
}

function getOrCreateFallbackMachineId(): string {
	if (cachedHardwareMachineId) return cachedHardwareMachineId;
	try {
		const existing = globalThis.localStorage?.getItem?.(MACHINE_ID_STORAGE_KEY);
		if (existing && /^[A-Za-z0-9_-]{8,128}$/.test(existing)) return existing;
	} catch {
		// ignore storage read error
	}
	const bytes = new Uint8Array(12);
	if (globalThis.crypto?.getRandomValues) {
		globalThis.crypto.getRandomValues(bytes);
	}
	const generated = `zq-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
	try {
		globalThis.localStorage?.setItem?.(MACHINE_ID_STORAGE_KEY, generated);
	} catch {
		// ignore storage write error
	}
	return generated;
}

async function resolveMachineId(): Promise<string> {
	if (cachedHardwareMachineId) return cachedHardwareMachineId;
	if (
		typeof window !== "undefined" &&
		typeof window.electronAPI?.getCommercialMachineId === "function"
	) {
		try {
			const ipcId = await window.electronAPI.getCommercialMachineId();
			if (typeof ipcId === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(ipcId.trim())) {
				cachedHardwareMachineId = ipcId.trim();
				try {
					globalThis.localStorage?.setItem?.(MACHINE_ID_STORAGE_KEY, cachedHardwareMachineId);
				} catch {
					// ignore storage mirror errors
				}
				return cachedHardwareMachineId;
			}
		} catch {
			// Fall back if IPC unavailable
		}
	}
	return getOrCreateFallbackMachineId();
}

export function isWithinOfflineGrace(
	lastOnlineVerifiedAt: number | null | undefined,
	nowMs: number = Date.now(),
): boolean {
	if (
		typeof lastOnlineVerifiedAt !== "number" ||
		!Number.isFinite(lastOnlineVerifiedAt) ||
		lastOnlineVerifiedAt <= 0
	) {
		return false;
	}
	if (lastOnlineVerifiedAt > nowMs + 60_000) {
		return false;
	}
	return nowMs - lastOnlineVerifiedAt <= OFFLINE_GRACE_PERIOD_MS;
}

async function verifyAndBindLicenseOnline(licenseKey: string): Promise<OnlineVerifyResult> {
	if (isVitestEnv) {
		if (vitestOnlineVerifierHook) {
			return vitestOnlineVerifierHook(licenseKey);
		}
		return { checked: true, valid: true };
	}
	if (typeof globalThis.fetch !== "function") {
		return { checked: false, valid: false, error: "当前运行环境不支持联网核验" };
	}
	try {
		const machineId = await resolveMachineId();
		const deviceName =
			typeof navigator !== "undefined"
				? String(navigator.platform || "desktop").slice(0, 64)
				: "desktop";
		const resp = await globalThis.fetch(`${COMMERCIAL_API_BASE_URL}/api/license/verify`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ licenseKey, machineId, deviceName }),
			signal: AbortSignal.timeout(8000),
		});
		const data = (await resp.json().catch(() => null)) as {
			ok?: boolean;
			valid?: boolean;
			status?: string;
			error?: string;
		} | null;
		if (!resp.ok || (data && data.valid === false)) {
			return {
				checked: true,
				valid: false,
				status: data?.status,
				error: data?.error || "授权码云端核验未通过",
			};
		}
		return { checked: true, valid: true };
	} catch {
		return {
			checked: false,
			valid: false,
			status: "network_error",
			error: "无法连接至授权核验服务器 zhique.us.ci，请检查网络或代理设置后重试",
		};
	}
}

export async function unbindAllDevices(params: {
	orderId?: string;
	licenseKey?: string;
	contact: string;
}): Promise<{
	ok: boolean;
	cleared?: boolean;
	previousCount?: number;
	message?: string;
	error?: string;
}> {
	if (typeof globalThis.fetch !== "function") {
		return { ok: false, error: "当前环境不支持网络请求" };
	}
	try {
		const resp = await globalThis.fetch(`${COMMERCIAL_API_BASE_URL}/api/license/unbind-all`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(params),
			signal: AbortSignal.timeout(8000),
		});
		const data = (await resp.json().catch(() => null)) as {
			ok?: boolean;
			cleared?: boolean;
			previousCount?: number;
			message?: string;
			error?: string;
		} | null;
		if (!resp.ok || !data?.ok) {
			return { ok: false, error: data?.error || "解绑旧设备失败，请核对信息" };
		}
		return {
			ok: true,
			cleared: data.cleared,
			previousCount: data.previousCount,
			message: data.message,
		};
	} catch {
		return { ok: false, error: "网络请求失败，请检查网络连接后重试" };
	}
}

export type CommercialPlan = "free" | "pro" | "lifetime";

export interface LicensePayload {
	v: number;
	p: "pro" | "lifetime";
	u: string;
	i: number;
	/** Optional expiry unix timestamp in milliseconds. Absent = lifetime. */
	e?: number;
}

export interface VerifyLicenseResult {
	valid: boolean;
	payload?: LicensePayload;
	status?: string;
	error?: string;
}

function hexToUint8Array(hex: string): Uint8Array {
	const clean = hex.trim();
	const out = new Uint8Array(clean.length / 2);
	for (let i = 0; i < out.length; i += 1) {
		out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
	}
	return out;
}

function base64UrlToUint8Array(b64url: string): Uint8Array {
	const base64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
	const padLen = (4 - (base64.length % 4)) % 4;
	const padded = base64 + "=".repeat(padLen);
	if (typeof Buffer !== "undefined") {
		return new Uint8Array(Buffer.from(padded, "base64"));
	}
	const binary = globalThis.atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

export function normalizeLicenseKey(rawKey: string): string {
	return rawKey.replace(/\s+/g, "");
}

export function isLicenseExpired(
	payload: Pick<LicensePayload, "e"> | null | undefined,
	nowMs: number = Date.now(),
): boolean {
	return typeof payload?.e === "number" && Number.isFinite(payload.e) && payload.e < nowMs;
}

export function getLicenseRemainingDays(
	payload: LicensePayload | null | undefined,
	nowMs: number = Date.now(),
): number | null {
	if (
		!payload ||
		payload.p === "lifetime" ||
		typeof payload.e !== "number" ||
		!Number.isFinite(payload.e)
	) {
		return null;
	}
	const diffMs = payload.e - nowMs;
	if (diffMs <= 0) return 0;
	return Math.ceil(diffMs / 86400_000);
}

/**
 * Verifies an offline Ed25519 license key (`ZQ1-<payloadB64>.<sigB64>`) using WebCrypto.
 */
export async function verifyLicenseKeyOffline(
	rawKey: string,
	nowMs: number = Date.now(),
	publicKeyHex?: string,
): Promise<VerifyLicenseResult> {
	const trimmed = normalizeLicenseKey(rawKey);
	if (!trimmed.startsWith("ZQ1-")) {
		return { valid: false, error: "激活码格式不正确（需以 ZQ1- 开头）" };
	}
	const body = trimmed.slice(4);
	const dotIdx = body.indexOf(".");
	if (dotIdx <= 0 || dotIdx === body.length - 1) {
		return { valid: false, error: "激活码结构不完整" };
	}

	const payloadB64 = body.slice(0, dotIdx);
	const sigB64 = body.slice(dotIdx + 1);

	let sigBytes: Uint8Array;
	let payloadBytes: Uint8Array;
	try {
		sigBytes = base64UrlToUint8Array(sigB64);
		payloadBytes = base64UrlToUint8Array(payloadB64);
	} catch {
		return { valid: false, error: "激活码编码解析失败" };
	}

	if (sigBytes.byteLength !== 64) {
		return { valid: false, error: "激活码签名长度无效" };
	}

	try {
		const pubKeyBytes = hexToUint8Array(activePublicKeyHex(publicKeyHex));
		const cryptoKey = await globalThis.crypto.subtle.importKey(
			"raw",
			pubKeyBytes as BufferSource,
			{ name: "Ed25519" },
			false,
			["verify"],
		);
		const msgBytes = new TextEncoder().encode(payloadB64);
		const verified = await globalThis.crypto.subtle.verify(
			{ name: "Ed25519" },
			cryptoKey,
			sigBytes as BufferSource,
			msgBytes as BufferSource,
		);
		if (!verified) {
			return { valid: false, error: "激活码签名校验失败，请确认是否输入正确" };
		}
	} catch (err) {
		return {
			valid: false,
			error: `验签引擎异常: ${err instanceof Error ? err.message : String(err)}`,
		};
	}

	let parsed: LicensePayload;
	try {
		const jsonStr = new TextDecoder().decode(payloadBytes);
		parsed = JSON.parse(jsonStr) as LicensePayload;
	} catch {
		return { valid: false, error: "激活码载荷损坏" };
	}

	if (
		!parsed ||
		parsed.v !== 1 ||
		(parsed.p !== "pro" && parsed.p !== "lifetime") ||
		typeof parsed.u !== "string" ||
		parsed.u.length === 0 ||
		(parsed.e !== undefined && (typeof parsed.e !== "number" || !Number.isFinite(parsed.e)))
	) {
		return { valid: false, error: "激活码版本或套餐类型不受支持" };
	}

	if (isLicenseExpired(parsed, nowMs)) {
		return { valid: false, error: "该激活码已过期，请续费或更换新激活码" };
	}

	return { valid: true, payload: parsed };
}

export function todayDateKey(now = new Date()): string {
	const yyyy = now.getFullYear();
	const mm = String(now.getMonth() + 1).padStart(2, "0");
	const dd = String(now.getDate()).padStart(2, "0");
	return `${yyyy}-${mm}-${dd}`;
}

interface StoredQuotaRecord {
	date: string;
	used: number;
}

let memoryQuota: StoredQuotaRecord | null = null;

function readStoredQuota(dateKey = todayDateKey()): number {
	try {
		const raw = globalThis.localStorage?.getItem?.(AI_QUOTA_STORAGE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as StoredQuotaRecord;
			if (parsed?.date === dateKey && typeof parsed.used === "number" && parsed.used >= 0) {
				memoryQuota = parsed;
				return parsed.used;
			}
		}
	} catch {}
	if (memoryQuota?.date === dateKey) {
		return memoryQuota.used;
	}
	return 0;
}

function writeStoredQuota(used: number, dateKey = todayDateKey()): void {
	memoryQuota = { date: dateKey, used };
	try {
		globalThis.localStorage?.setItem?.(
			AI_QUOTA_STORAGE_KEY,
			JSON.stringify({ date: dateKey, used }),
		);
	} catch {
		// ignore storage errors in restricted environments
	}
}

interface StoredLicenseRecord {
	key: string;
	payload: LicensePayload;
	lastOnlineVerifiedAt?: number;
}

function readRawStoredLicense(): StoredLicenseRecord | null {
	try {
		const raw = globalThis.localStorage?.getItem(LICENSE_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as StoredLicenseRecord;
		if (!parsed?.key || !parsed?.payload) return null;
		if (
			typeof parsed.payload.e === "number" &&
			Number.isFinite(parsed.payload.e) &&
			parsed.payload.e < Date.now()
		) {
			return null;
		}
		return parsed;
	} catch {
		return null;
	}
}

function readStoredLicense(): (StoredLicenseRecord & { lastOnlineVerifiedAt: number }) | null {
	const parsed = readRawStoredLicense();
	if (!parsed) return null;
	if (!isWithinOfflineGrace(parsed.lastOnlineVerifiedAt)) {
		return null;
	}
	return {
		...parsed,
		lastOnlineVerifiedAt: parsed.lastOnlineVerifiedAt as number,
	};
}

export interface CommercialState {
	isPro: boolean;
	plan: CommercialPlan;
	licenseKey: string | null;
	licensePayload: LicensePayload | null;
	lastOnlineVerifiedAt: number | null;
	dailyAiUsed: number;
	dailyAiLimit: number;
	activateModalOpen: boolean;
	setActivateModalOpen: (open: boolean) => void;
	activateLicense: (rawKey: string) => Promise<VerifyLicenseResult>;
	deactivateLicense: () => void;
	ensureLicenseValid: () => boolean;
	canUseAiTurn: () => boolean;
	consumeAiTurn: () => { allowed: boolean; remaining: number };
	refreshQuota: (resetForTest?: boolean) => void;
}

const rawBootStored = readRawStoredLicense();
const initialStored = readStoredLicense();

function syncLicenseKeyToMain(key: string | null): void {
	if (typeof window === "undefined") return;
	void window.electronAPI?.setCommercialLicenseKey?.(key);
}

function persistLicenseRecord(
	key: string,
	payload: LicensePayload,
	lastOnlineVerifiedAt: number,
): void {
	try {
		globalThis.localStorage?.setItem(
			LICENSE_STORAGE_KEY,
			JSON.stringify({ key, payload, lastOnlineVerifiedAt }),
		);
	} catch {
		// ignore storage errors in restricted environments
	}
}

export const useCommercialStore = create<CommercialState>((set, get) => ({
	isPro: Boolean(initialStored),
	plan: initialStored?.payload.p ?? "free",
	licenseKey: initialStored?.key ?? null,
	licensePayload: initialStored?.payload ?? null,
	lastOnlineVerifiedAt: initialStored?.lastOnlineVerifiedAt ?? null,
	dailyAiUsed: readStoredQuota(),
	dailyAiLimit: FREE_DAILY_AI_LIMIT,
	activateModalOpen: false,
	setActivateModalOpen: (open) => set({ activateModalOpen: open }),
	activateLicense: async (rawKey: string) => {
		const normalized = normalizeLicenseKey(rawKey);
		const res = await verifyLicenseKeyOffline(normalized);
		if (!res.valid || !res.payload) {
			return res;
		}
		// Require live online verification + device binding on activation (prevents hosts bypass)
		const cloudCheck = await verifyAndBindLicenseOnline(normalized);
		if (!cloudCheck.checked || !cloudCheck.valid) {
			return {
				valid: false,
				status: cloudCheck.status,
				error: cloudCheck.error ?? "激活授权码与绑定设备需要联网核验，请检查网络设置后重试",
			};
		}
		const verifiedAt = Date.now();
		persistLicenseRecord(normalized, res.payload, verifiedAt);
		set({
			isPro: true,
			plan: res.payload.p,
			licenseKey: normalized,
			licensePayload: res.payload,
			lastOnlineVerifiedAt: verifiedAt,
		});
		syncLicenseKeyToMain(normalized);
		return res;
	},
	deactivateLicense: () => {
		const currentKey = get().licenseKey;
		if (currentKey && !isVitestEnv && typeof globalThis.fetch === "function") {
			void resolveMachineId().then((machineId) =>
				globalThis
					.fetch(`${COMMERCIAL_API_BASE_URL}/api/license/deactivate`, {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ licenseKey: currentKey, machineId }),
					})
					.catch(() => {
						// Best-effort device unbind
					}),
			);
		}
		try {
			globalThis.localStorage?.removeItem(LICENSE_STORAGE_KEY);
		} catch {}
		syncLicenseKeyToMain(null);
		set({
			isPro: false,
			plan: "free",
			licenseKey: null,
			licensePayload: null,
			lastOnlineVerifiedAt: null,
		});
	},
	ensureLicenseValid: () => {
		const state = get();
		if (!state.isPro) return false;
		if (
			isLicenseExpired(state.licensePayload) ||
			!isWithinOfflineGrace(state.lastOnlineVerifiedAt)
		) {
			try {
				globalThis.localStorage?.removeItem(LICENSE_STORAGE_KEY);
			} catch {}
			syncLicenseKeyToMain(null);
			set({
				isPro: false,
				plan: "free",
				licenseKey: null,
				licensePayload: null,
				lastOnlineVerifiedAt: null,
			});
			return false;
		}
		return true;
	},
	canUseAiTurn: () => {
		const state = get();
		if (state.ensureLicenseValid()) return true;
		const used = readStoredQuota();
		if (used !== get().dailyAiUsed) {
			set({ dailyAiUsed: used });
		}
		return used < state.dailyAiLimit;
	},
	consumeAiTurn: () => {
		const state = get();
		if (state.ensureLicenseValid()) {
			return { allowed: true, remaining: Number.POSITIVE_INFINITY };
		}
		const used = readStoredQuota();
		if (used >= state.dailyAiLimit) {
			set({ dailyAiUsed: used });
			return { allowed: false, remaining: 0 };
		}
		const nextUsed = used + 1;
		writeStoredQuota(nextUsed);
		set({ dailyAiUsed: nextUsed });
		return { allowed: true, remaining: Math.max(0, state.dailyAiLimit - nextUsed) };
	},
	refreshQuota: (resetForTest = false) => {
		if (resetForTest) {
			memoryQuota = null;
			try {
				globalThis.localStorage?.removeItem?.(AI_QUOTA_STORAGE_KEY);
			} catch {}
		}
		set({ dailyAiUsed: readStoredQuota() });
	},
}));

// Re-verify persisted license asynchronously on boot (offline Ed25519 + 7-day offline grace cap)
if (rawBootStored) {
	void verifyLicenseKeyOffline(rawBootStored.key).then(async (res) => {
		if (!res.valid || !res.payload) {
			useCommercialStore.getState().deactivateLicense();
			return;
		}
		const cloud = await verifyAndBindLicenseOnline(rawBootStored.key);
		if (cloud.checked && cloud.valid) {
			const verifiedAt = Date.now();
			persistLicenseRecord(rawBootStored.key, res.payload, verifiedAt);
			useCommercialStore.setState({
				isPro: true,
				plan: res.payload.p,
				licenseKey: rawBootStored.key,
				licensePayload: res.payload,
				lastOnlineVerifiedAt: verifiedAt,
			});
			syncLicenseKeyToMain(rawBootStored.key);
			return;
		}
		if (cloud.checked && !cloud.valid) {
			useCommercialStore.getState().deactivateLicense();
			return;
		}
		// Unreachable online: only permit within 7-day offline grace window
		if (isWithinOfflineGrace(rawBootStored.lastOnlineVerifiedAt)) {
			syncLicenseKeyToMain(rawBootStored.key);
		} else {
			try {
				globalThis.localStorage?.removeItem(LICENSE_STORAGE_KEY);
			} catch {}
			syncLicenseKeyToMain(null);
			useCommercialStore.setState({
				isPro: false,
				plan: "free",
				licenseKey: null,
				licensePayload: null,
				lastOnlineVerifiedAt: null,
			});
		}
	});
} else {
	syncLicenseKeyToMain(null);
}

/**
 * Injects a bottom-right brand watermark (`纸雀 · 免费版`) into the native compositor
 * scene description for every clip when exporting on the Free tier.
 * Leaves `sceneDesc` completely untouched for Pro / Lifetime users.
 */
export function withCommercialWatermark(
	sceneDesc: SceneDescription,
	clips: CompositorClipInput[],
	isPro: boolean,
): SceneDescription {
	if (isPro || clips.length === 0) {
		return sceneDesc;
	}
	const watermarkAnnotations: SceneAnnotation[] = clips.map((clip, clipIndex) => ({
		id: `__zhique_watermark_${clipIndex}`,
		startSec: clip.sourceStartSec,
		endSec: Math.max(clip.sourceStartSec + 0.05, clip.sourceEndSec),
		clipIndex,
		kind: "text",
		space: "frame",
		x: 0.76,
		y: 0.92,
		w: 0.22,
		h: 0.055,
		zIndex: 999999,
		text: {
			content: BRAND_WATERMARK_TEXT,
			color: "#ffffffd9",
			backgroundColor: "#00000066",
			fontSizeRel: 0.022,
			fontFamily: "Inter",
			fontWeight: "bold",
			fontStyle: "normal",
			textDecoration: "none",
			textAlign: "center",
			verticalAlign: "center",
			animation: null,
		},
	}));
	return {
		...sceneDesc,
		annotations: [...(sceneDesc.annotations ?? []), ...watermarkAnnotations],
	};
}

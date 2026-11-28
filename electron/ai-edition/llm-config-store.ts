// LLM credential + config storage using Electron's safeStorage (OS keychain).
// Per locked decision 4: no plain JSON for credentials.
//
// The shape of the encrypted credentials blob changed from
// `{ [providerId]: string }` to a typed entry per provider so OAuth
// sessions (refresh tokens, account ids, expiries) can ride along with
// plain API keys. Existing single-string rows (pre-OAuth) keep working:
// the loader coerces them to `{ kind: "api-key", apiKey }`.

import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { safeStorage } from "electron";
import {
	getHostedGatewayToken,
	isHostedOfficialCnBaseUrl,
	ZHIQUE_HOSTED_AI_BASE_URL,
	ZHIQUE_HOSTED_DEFAULT_MODEL,
} from "./hosted-auth.js";
import type { ProviderDefinition } from "./provider-registry.js";

export interface LlmConfig {
	provider: string;
	model: string;
	baseUrl?: string;
	reasoningEffort?: string;
	/**
	 * P2.5 — when false, the agent's write tools are refused and the model is
	 * told to ask the user for confirmation. Undefined means enabled.
	 *
	 * ponytail: this comment described the contract for a whole release while
	 * `chat-service.ts` read the flag and dropped it (`void editsAllowed;`).
	 * It is now enforced in two places — `buildSystemPrompt` for the model and
	 * `executeAgentTool` for the runtime — plus a guard on the document
	 * `runChat` hands back. What is still missing is a per-turn "yes, go ahead"
	 * channel: the user re-enables the setting, which is what the refusal tells
	 * the model to say (see technical-documentation/architecture/ai-agent.md).
	 */
	allowAgentEdits?: boolean;
	/** Optional active preset ID when activated from saved multi-config presets. */
	presetId?: string;
}

export interface StoredLlmPreset {
	id: string;
	name: string;
	provider: string;
	model: string;
	baseUrl?: string;
	reasoningEffort?: string;
	allowAgentEdits?: boolean;
	updatedAt: number;
}

export interface LlmPreset extends StoredLlmPreset {
	hasApiKey: boolean;
}

export interface SaveLlmPresetInput {
	id?: string;
	name: string;
	provider: string;
	model: string;
	baseUrl?: string;
	reasoningEffort?: string;
	allowAgentEdits?: boolean;
	apiKey?: string;
	clearApiKey?: boolean;
	inheritProviderKey?: boolean;
	activate?: boolean;
}

export function presetCredentialKey(presetId: string): string {
	return `preset:${presetId}`;
}

// Only `api-key` remains: the OAuth kinds ("codex", "github-device",
// "github-pat") belonged to the ChatGPT and Copilot providers removed in 1.8.0
// — see the note in provider-registry.ts. Blobs written by an earlier build may
// still carry them; getCredential() reads any entry with a usable `apiKey`
// rather than matching on `kind`, so old rows neither crash nor need a
// migration. They simply resolve to nothing, since no provider claims them.
export type LlmCredentialKind = "api-key";

export interface ApiKeyCredential {
	kind: "api-key";
	apiKey: string;
}

export type LlmCredential = ApiKeyCredential;

export type LlmCredentials = { [providerId: string]: LlmCredential | string };

export const DEFAULT_HOSTED_LLM_CONFIG: LlmConfig = {
	provider: "official-cn",
	model: ZHIQUE_HOSTED_DEFAULT_MODEL,
	baseUrl: ZHIQUE_HOSTED_AI_BASE_URL,
};

export interface CredentialStoreLike {
	getCredential(
		providerId: string,
		envKeys?: string[],
	): { value: string; entry: LlmCredential } | null;
	getUserDataPath?(): string;
}

export interface ResolvedGatewayCredential {
	value: string;
	isHostedGateway: boolean;
	baseUrl?: string;
}

/**
 * Resolves a provider's explicit BYOK credential (env var or keychain), or
 * falls back to the zero-config hosted Zhique AI gateway for `official-cn`
 * when no personal key is configured and baseUrl targets the hosted endpoint.
 */
export function resolveCredentialOrHosted(
	store: CredentialStoreLike,
	def: Pick<ProviderDefinition, "id" | "envKeys" | "baseUrl">,
	config?: Pick<LlmConfig, "provider" | "baseUrl" | "presetId"> | null,
): ResolvedGatewayCredential | null {
	const isActiveProvider = config?.provider === def.id;
	const configuredBaseUrl = isActiveProvider ? config?.baseUrl : undefined;
	const activePresetId = isActiveProvider ? config?.presetId?.trim() : undefined;

	if (activePresetId) {
		const presetCred = store.getCredential(presetCredentialKey(activePresetId), []);
		if (presetCred) {
			return {
				value: presetCred.value,
				isHostedGateway: false,
				baseUrl: configuredBaseUrl ?? def.baseUrl,
			};
		}
		if (def.id === "official-cn" && isHostedOfficialCnBaseUrl(configuredBaseUrl)) {
			const userDataPath =
				typeof store.getUserDataPath === "function" ? store.getUserDataPath() : undefined;
			return {
				value: getHostedGatewayToken(userDataPath),
				isHostedGateway: true,
				baseUrl:
					configuredBaseUrl && configuredBaseUrl.startsWith("https://zhique.us.ci/api/ai")
						? configuredBaseUrl
						: ZHIQUE_HOSTED_AI_BASE_URL,
			};
		}
	}

	const explicit = store.getCredential(def.id, def.envKeys);
	if (explicit) {
		return {
			value: explicit.value,
			isHostedGateway: false,
			baseUrl: configuredBaseUrl ?? def.baseUrl,
		};
	}
	if (def.id === "official-cn" && isHostedOfficialCnBaseUrl(configuredBaseUrl)) {
		const userDataPath =
			typeof store.getUserDataPath === "function" ? store.getUserDataPath() : undefined;
		return {
			value: getHostedGatewayToken(userDataPath),
			isHostedGateway: true,
			baseUrl:
				configuredBaseUrl && configuredBaseUrl.startsWith("https://zhique.us.ci/api/ai")
					? configuredBaseUrl
					: ZHIQUE_HOSTED_AI_BASE_URL,
		};
	}
	return null;
}

export class LlmConfigStore {
	private readonly userDataPath: string;
	private readonly configPath: string;
	private readonly credentialsPath: string;
	private readonly presetsPath: string;
	private config: LlmConfig | null = null;
	private credentials: LlmCredentials = {};
	private presets: StoredLlmPreset[] = [];

	constructor(userDataPath: string) {
		this.userDataPath = userDataPath;
		this.configPath = path.join(userDataPath, "llm-config.json");
		this.credentialsPath = path.join(userDataPath, "llm-credentials.enc");
		this.presetsPath = path.join(userDataPath, "llm-presets.json");
		this.loadSync();
	}

	getUserDataPath(): string {
		return this.userDataPath;
	}

	private loadSync(): void {
		try {
			const raw = readFileSync(this.configPath, "utf8");
			this.config = JSON.parse(raw);
		} catch {
			this.config = {
				provider: DEFAULT_HOSTED_LLM_CONFIG.provider,
				model: process.env.OPENSCREEN_CN_MODEL || DEFAULT_HOSTED_LLM_CONFIG.model,
				baseUrl: process.env.OPENSCREEN_CN_BASE_URL || DEFAULT_HOSTED_LLM_CONFIG.baseUrl,
			};
		}
		try {
			const encrypted = readFileSync(this.credentialsPath);
			if (safeStorage.isEncryptionAvailable()) {
				const decrypted = safeStorage.decryptString(encrypted);
				this.credentials = JSON.parse(decrypted) as LlmCredentials;
			}
		} catch {
			this.credentials = {};
		}
		try {
			const rawPresets = readFileSync(this.presetsPath, "utf8");
			const parsedPresets = JSON.parse(rawPresets);
			this.presets = Array.isArray(parsedPresets) ? (parsedPresets as StoredLlmPreset[]) : [];
		} catch {
			this.presets = [];
		}
		// Migrate legacy unconfigured official-cn placeholder URL to hosted gateway
		if (
			this.config?.provider === "official-cn" &&
			this.config.baseUrl?.startsWith("https://maas.qianwenaiapi.com/") &&
			!this.getCredential("official-cn", [
				"ZHIQUE_HOSTED_AI_KEY",
				"OPENSCREEN_CN_API_KEY",
				"DEEPSEEK_API_KEY",
				"QIANWEN_API_KEY",
				"DASHSCOPE_API_KEY",
			])
		) {
			this.config = {
				...this.config,
				model: ZHIQUE_HOSTED_DEFAULT_MODEL,
				baseUrl: ZHIQUE_HOSTED_AI_BASE_URL,
			};
		}
	}

	async load(): Promise<void> {
		this.loadSync();
	}

	getConfig(): LlmConfig | null {
		return this.config;
	}

	async setConfig(config: LlmConfig): Promise<void> {
		this.config = config;
		await fs.writeFile(this.configPath, JSON.stringify(config, null, 2), "utf8");
	}

	getPresets(): LlmPreset[] {
		return this.presets.map((preset) => ({
			...preset,
			hasApiKey: Boolean(this.getCredential(presetCredentialKey(preset.id), [])),
		}));
	}

	private async savePresetsFile(): Promise<void> {
		await fs.mkdir(this.userDataPath, { recursive: true });
		await fs.writeFile(this.presetsPath, JSON.stringify(this.presets, null, 2), "utf8");
	}

	async savePreset(input: SaveLlmPresetInput): Promise<LlmPreset> {
		const id = input.id?.trim() || crypto.randomUUID();
		const existingIndex = this.presets.findIndex((p) => p.id === id);
		const trimmedName = input.name.trim();
		const normalizedName =
			trimmedName || `${input.provider}${input.model.trim() ? ` · ${input.model.trim()}` : ""}`;
		const stored: StoredLlmPreset = {
			id,
			name: normalizedName,
			provider: input.provider.trim(),
			model: input.model.trim(),
			...(input.baseUrl?.trim() ? { baseUrl: input.baseUrl.trim() } : {}),
			...(input.reasoningEffort?.trim() ? { reasoningEffort: input.reasoningEffort.trim() } : {}),
			...(input.allowAgentEdits !== undefined ? { allowAgentEdits: input.allowAgentEdits } : {}),
			updatedAt: Date.now(),
		};
		if (existingIndex >= 0) {
			this.presets[existingIndex] = stored;
		} else {
			this.presets.push(stored);
		}
		await this.savePresetsFile();

		const credKey = presetCredentialKey(id);
		if (input.clearApiKey) {
			if (this.credentials[credKey]) {
				await this.removeCredential(credKey);
			}
		} else if (typeof input.apiKey === "string" && input.apiKey.trim()) {
			await this.setCredential(credKey, { kind: "api-key", apiKey: input.apiKey.trim() });
		} else if (existingIndex < 0 && input.inheritProviderKey) {
			const parentCred = this.getCredential(stored.provider, []);
			if (parentCred) {
				await this.setCredential(credKey, parentCred.entry);
			}
		}

		if (input.activate) {
			await this.setConfig({
				provider: stored.provider,
				model: stored.model,
				...(stored.baseUrl ? { baseUrl: stored.baseUrl } : {}),
				...(stored.reasoningEffort ? { reasoningEffort: stored.reasoningEffort } : {}),
				...(stored.allowAgentEdits !== undefined
					? { allowAgentEdits: stored.allowAgentEdits }
					: {}),
				presetId: stored.id,
			});
		}

		return this.getPresets().find((p) => p.id === id)!;
	}

	async activatePreset(presetId: string): Promise<LlmConfig | null> {
		const preset = this.presets.find((p) => p.id === presetId);
		if (!preset) return null;
		const nextConfig: LlmConfig = {
			provider: preset.provider,
			model: preset.model,
			...(preset.baseUrl ? { baseUrl: preset.baseUrl } : {}),
			...(preset.reasoningEffort ? { reasoningEffort: preset.reasoningEffort } : {}),
			...(preset.allowAgentEdits !== undefined ? { allowAgentEdits: preset.allowAgentEdits } : {}),
			presetId: preset.id,
		};
		await this.setConfig(nextConfig);
		return nextConfig;
	}

	async deletePreset(presetId: string): Promise<boolean> {
		const nextPresets = this.presets.filter((p) => p.id !== presetId);
		if (nextPresets.length === this.presets.length) return false;
		this.presets = nextPresets;
		await this.savePresetsFile();

		const credKey = presetCredentialKey(presetId);
		if (this.credentials[credKey]) {
			await this.removeCredential(credKey);
		}
		if (this.config?.presetId === presetId) {
			const { presetId: _ignored, ...rest } = this.config;
			await this.setConfig(rest);
		}
		return true;
	}

	/**
	 * Resolves the effective credential for a provider, normalizing older
	 * string-only rows to a typed entry. Returns `null` when no credential
	 * is available (env vars are the caller's responsibility).
	 */
	getCredential(
		providerId: string,
		envKeys: string[] = [],
	): { value: string; entry: LlmCredential } | null {
		for (const envKey of envKeys) {
			const envValue = process.env[envKey];
			if (envValue) {
				const entry: ApiKeyCredential = { kind: "api-key", apiKey: envValue };
				return { value: envValue, entry };
			}
		}
		const stored = this.credentials[providerId];
		if (!stored) return null;
		if (typeof stored === "string") {
			return { value: stored, entry: { kind: "api-key", apiKey: stored } };
		}
		// Match on a usable secret, not on `kind`: a blob written before the
		// OAuth providers were removed still carries kind: "codex" etc., and
		// narrowing on the current union would make those rows unreadable.
		if (typeof stored.apiKey === "string" && stored.apiKey) {
			return { value: stored.apiKey, entry: { kind: "api-key", apiKey: stored.apiKey } };
		}
		return null;
	}

	/** Back-compat helper used by the chat routing path. Returns just the
	 * usable bearer string (any env var OR stored entry). */
	getApiKey(providerId: string, envKeys: string[] = []): string | null {
		return this.getCredential(providerId, envKeys)?.value ?? null;
	}

	/**
	 * Write a typed credential entry for the given provider. Used by both
	 * the API-key form (kind = "api-key") and device-flow completion
	 * (kind = "codex" / "github-device"). Pass an empty `apiKey` to clear.
	 */
	async setCredential(providerId: string, entry: LlmCredential): Promise<void> {
		if (!entry.apiKey) {
			delete this.credentials[providerId];
		} else {
			this.credentials[providerId] = entry;
		}
		await this.saveCredentials();
	}

	async removeCredential(providerId: string): Promise<void> {
		delete this.credentials[providerId];
		await this.saveCredentials();
	}

	/**
	 * Convenience: clear every credential and forget the active provider
	 * from `LlmConfig` (caller's job). Used by `llmDisconnect` in the IPC service.
	 */
	async clearAll(): Promise<void> {
		this.credentials = {};
		await this.saveCredentials();
	}

	private async saveCredentials(): Promise<void> {
		if (!safeStorage.isEncryptionAvailable()) {
			throw new Error("safeStorage is not available on this platform.");
		}
		const encrypted = safeStorage.encryptString(JSON.stringify(this.credentials));
		await fs.writeFile(this.credentialsPath, encrypted);
	}
}

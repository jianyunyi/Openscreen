import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	safeStorage: {
		isEncryptionAvailable: () => false,
		decryptString: () => "",
		encryptString: () => Buffer.from(""),
	},
}));

import {
	getHostedGatewayToken,
	getOrCreateHostedFreeClientId,
	isHostedOfficialCnBaseUrl,
	setHostedGatewayLicenseKey,
	ZHIQUE_HOSTED_AI_BASE_URL,
	ZHIQUE_HOSTED_DEFAULT_MODEL,
} from "./hosted-auth";
import {
	DEFAULT_HOSTED_LLM_CONFIG,
	LlmConfigStore,
	resolveCredentialOrHosted,
} from "./llm-config-store";
import { PROVIDER_DEFINITIONS } from "./provider-registry";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), "zhique-hosted-auth-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	setHostedGatewayLicenseKey(null);
	for (const dir of tempDirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("hosted-auth & hosted gateway fallback", () => {
	it("defaults official-cn provider to hosted Zhique gateway", () => {
		const def = PROVIDER_DEFINITIONS.find((d) => d.id === "official-cn");
		expect(def).toBeDefined();
		expect(def?.baseUrl).toBe(ZHIQUE_HOSTED_AI_BASE_URL);
		expect(def?.defaultModel).toBe(ZHIQUE_HOSTED_DEFAULT_MODEL);
		expect(DEFAULT_HOSTED_LLM_CONFIG).toEqual({
			provider: "official-cn",
			model: ZHIQUE_HOSTED_DEFAULT_MODEL,
			baseUrl: ZHIQUE_HOSTED_AI_BASE_URL,
		});
	});

	it("initializes fresh LlmConfigStore with DEFAULT_HOSTED_LLM_CONFIG", () => {
		const dir = makeTempDir();
		const store = new LlmConfigStore(dir);
		expect(store.getConfig()).toEqual(DEFAULT_HOSTED_LLM_CONFIG);
	});

	it("persists a stable free client id and prefers valid ZQ1 license keys", () => {
		const dir = makeTempDir();
		const freeId1 = getOrCreateHostedFreeClientId(dir);
		const freeId2 = getOrCreateHostedFreeClientId(dir);
		expect(freeId1).toMatch(/^[a-f0-9]{24}$/);
		expect(freeId2).toBe(freeId1);
		expect(getHostedGatewayToken(dir)).toBe(`ZQFREE-${freeId1}`);

		setHostedGatewayLicenseKey("ZQ1-demo-license-token", dir);
		expect(getHostedGatewayToken(dir)).toBe("ZQ1-demo-license-token");

		setHostedGatewayLicenseKey(null, dir);
		expect(getHostedGatewayToken(dir)).toBe(`ZQFREE-${freeId1}`);
	});

	it("prefers explicit personal BYOK key over hosted fallback", () => {
		const dir = makeTempDir();
		const store = new LlmConfigStore(dir);
		const officialDef = PROVIDER_DEFINITIONS.find((d) => d.id === "official-cn")!;
		const openaiDef = PROVIDER_DEFINITIONS.find((d) => d.id === "openai")!;

		for (const envKey of officialDef.envKeys ?? []) {
			vi.stubEnv(envKey, "");
		}
		vi.stubEnv("OPENAI_API_KEY", "");
		try {
			// Without explicit key: official-cn resolves hosted token, openai resolves null
			const hostedRes = resolveCredentialOrHosted(store, officialDef, store.getConfig());
			expect(hostedRes?.isHostedGateway).toBe(true);
			expect(hostedRes?.value).toMatch(/^(ZQ1-|ZQFREE-)/);
			expect(hostedRes?.baseUrl).toBe(ZHIQUE_HOSTED_AI_BASE_URL);
			expect(resolveCredentialOrHosted(store, openaiDef, null)).toBeNull();

			// With explicit personal key in env: official-cn switches to BYOK mode
			vi.stubEnv("DEEPSEEK_API_KEY", "sk-personal-byok-key");
			const byokRes = resolveCredentialOrHosted(store, officialDef, {
				provider: "official-cn",
				presetId: "deepseek-chat",
				baseUrl: "https://api.deepseek.com/v1",
			});
			expect(byokRes).toEqual({
				value: "sk-personal-byok-key",
				isHostedGateway: false,
				baseUrl: "https://api.deepseek.com/v1",
			});
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it("recognizes hosted vs custom official-cn base URLs", () => {
		expect(isHostedOfficialCnBaseUrl(undefined)).toBe(true);
		expect(isHostedOfficialCnBaseUrl(ZHIQUE_HOSTED_AI_BASE_URL)).toBe(true);
		expect(isHostedOfficialCnBaseUrl("https://api.deepseek.com/v1")).toBe(false);
	});
});

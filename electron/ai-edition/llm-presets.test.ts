import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	safeStorage: {
		isEncryptionAvailable: () => true,
		encryptString: (plain: string) => Buffer.from(plain, "utf8"),
		decryptString: (buf: Buffer) => buf.toString("utf8"),
	},
}));

import {
	AiEditionService,
	type AiEditionServiceOptions,
} from "../native-bridge/services/aiEditionService";
import { ZHIQUE_HOSTED_AI_BASE_URL } from "./hosted-auth";
import { LlmConfigStore, presetCredentialKey, resolveCredentialOrHosted } from "./llm-config-store";
import { PROVIDER_DEFINITIONS } from "./provider-registry";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), "zhique-presets-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("LlmConfigStore & AiEditionService multi-config presets", () => {
	it("saves multiple isolated presets, encrypts per-preset API keys, and switches cleanly", async () => {
		const dir = makeTempDir();
		const store = new LlmConfigStore(dir);
		const compatDef = PROVIDER_DEFINITIONS.find((d) => d.id === "openai-compatible")!;
		const officialDef = PROVIDER_DEFINITIONS.find((d) => d.id === "official-cn")!;

		const dsPreset = await store.savePreset({
			name: "公司 DeepSeek",
			provider: "openai-compatible",
			model: "deepseek-chat",
			baseUrl: "https://api.deepseek.com/v1",
			apiKey: "sk-company-ds-123",
			activate: true,
		});
		const sfPreset = await store.savePreset({
			name: "硅基流动 Qwen",
			provider: "openai-compatible",
			model: "Qwen/Qwen2.5-72B-Instruct",
			baseUrl: "https://api.siliconflow.cn/v1",
			apiKey: "sk-siliconflow-456",
			activate: false,
		});
		const hostedPreset = await store.savePreset({
			name: "纸雀官方免配网关",
			provider: "official-cn",
			model: "zhique-ai-auto",
			baseUrl: ZHIQUE_HOSTED_AI_BASE_URL,
			activate: false,
		});

		expect(dsPreset.hasApiKey).toBe(true);
		expect(sfPreset.hasApiKey).toBe(true);
		expect(hostedPreset.hasApiKey).toBe(false);

		// Secrets must NEVER appear in plain JSON presets file
		const presetsJson = readFileSync(path.join(dir, "llm-presets.json"), "utf8");
		expect(presetsJson).not.toContain("sk-company-ds-123");
		expect(presetsJson).not.toContain("sk-siliconflow-456");

		// Active is Company DeepSeek
		expect(store.getConfig()?.presetId).toBe(dsPreset.id);
		expect(resolveCredentialOrHosted(store, compatDef, store.getConfig())).toEqual({
			value: "sk-company-ds-123",
			isHostedGateway: false,
			baseUrl: "https://api.deepseek.com/v1",
		});

		// Switch to SiliconFlow preset
		await store.activatePreset(sfPreset.id);
		expect(store.getConfig()?.presetId).toBe(sfPreset.id);
		expect(resolveCredentialOrHosted(store, compatDef, store.getConfig())).toEqual({
			value: "sk-siliconflow-456",
			isHostedGateway: false,
			baseUrl: "https://api.siliconflow.cn/v1",
		});

		// Switch to Hosted official-cn preset even if a provider-level key exists
		await store.setCredential("official-cn", { kind: "api-key", apiKey: "sk-provider-override" });
		await store.activatePreset(hostedPreset.id);
		const hostedResolved = resolveCredentialOrHosted(store, officialDef, store.getConfig());
		expect(hostedResolved?.isHostedGateway).toBe(true);
		expect(hostedResolved?.baseUrl).toBe(ZHIQUE_HOSTED_AI_BASE_URL);

		// Reload from disk and verify persistence
		const reloaded = new LlmConfigStore(dir);
		expect(reloaded.getPresets()).toHaveLength(3);
		expect(reloaded.getCredential(presetCredentialKey(sfPreset.id), [])?.value).toBe(
			"sk-siliconflow-456",
		);

		// Deleting active preset clears presetId and encrypted secret
		await reloaded.deletePreset(hostedPreset.id);
		expect(reloaded.getPresets()).toHaveLength(2);
		expect(reloaded.getConfig()?.presetId).toBeUndefined();
		await reloaded.deletePreset(dsPreset.id);
		expect(reloaded.getCredential(presetCredentialKey(dsPreset.id), [])).toBeNull();
	});

	it("exposes presets via AiEditionService snapshot and marks preset providers as connected", async () => {
		const dir = makeTempDir();
		const store = new LlmConfigStore(dir);
		const service = new AiEditionService({
			documents: { listProjects: async () => [] },
			llmConfig: () => store,
		} as unknown as AiEditionServiceOptions);

		const saveRes = await service.llmSavePreset({
			name: "个人中转 OneAPI",
			provider: "openai-compatible",
			model: "gpt-4o-mini",
			baseUrl: "https://oneapi.example.com/v1",
			apiKey: "sk-oneapi-secret",
			activate: true,
		});
		expect(saveRes.success).toBe(true);
		expect(saveRes.snapshot?.presets).toHaveLength(1);
		expect(saveRes.snapshot?.connectedProviders).toContain("openai-compatible");
		expect(saveRes.snapshot?.config?.presetId).toBe(saveRes.preset?.id);

		const snap = await service.llmGetSnapshot();
		expect(snap.presets?.[0]?.name).toBe("个人中转 OneAPI");
		expect(snap.presets?.[0]?.hasApiKey).toBe(true);

		const delRes = await service.llmDeletePreset(saveRes.preset!.id);
		expect(delRes.success).toBe(true);
		expect(delRes.snapshot?.presets).toHaveLength(0);
	});
});

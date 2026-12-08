import { describe, expect, it, vi } from "vitest";
import {
	STYLE_PRESET_FORMAT,
	STYLE_PRESET_FORMAT_VERSION,
	type StylePresetAppearance,
} from "./stylePresets";
import {
	downloadMarketTemplate,
	fetchMarketTemplates,
	publishMarketTemplate,
} from "./templateMarket";

const SAMPLE_APPEARANCE: StylePresetAppearance = {
	wallpaper: "/wallpapers/wallpaper3.jpg",
	wallpaperMotion: "drift",
	frame: "window",
	frameTheme: "dark",
	aspectRatio: "16:9",
	shadowIntensity: 0.2,
	backgroundBlur: 0,
	motionBlurAmount: 0.2,
	depthOfField: true,
	borderRadius: 40,
	padding: 50,
	webcamLayoutPreset: "picture-in-picture",
	webcamMaskShape: "square",
	webcamRoundness: 1,
	webcamMirrored: true,
	webcamReactiveZoom: true,
	webcamSizePreset: 25,
	webcamBackgroundMode: "blur",
	webcamWallpaper: "#112233",
	webcamBlurIntensity: 0.5,
	cursor: {
		size: 3,
		smoothing: 0.67,
		motionBlur: 0.35,
		clickBounce: 1,
		model3d: false,
		asArrow: [],
		clickImpact: false,
		clickSound: false,
		clickSoundGainDb: 0,
	},
	cursorShow: true,
	cursorAutoHide: false,
	cursorTheme: "default",
};

describe("templateMarket", () => {
	it("fetches market templates with category and query params", async () => {
		const mockFetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					ok: true,
					templates: [
						{
							id: "tpl_001",
							name: "90s 胶片质感",
							category: "film",
							tags: ["retro"],
							downloads: 12,
							createdAt: "2026-12-08T12:00:00.000Z",
						},
					],
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);

		const list = await fetchMarketTemplates({
			baseUrl: "https://example.workers.dev",
			category: "film",
			query: "胶片",
			fetchFn: mockFetch,
		});

		expect(mockFetch).toHaveBeenCalledWith(
			"https://example.workers.dev/api/templates?category=film&q=%E8%83%B6%E7%89%87",
			{ method: "GET" },
		);
		expect(list).toHaveLength(1);
		expect(list[0].id).toBe("tpl_001");
	});

	it("downloads and validates a template preset file", async () => {
		const presetJson = JSON.stringify({
			format: STYLE_PRESET_FORMAT,
			version: STYLE_PRESET_FORMAT_VERSION,
			name: "极简无框直出",
			exportedAt: "2026-12-08T12:00:00.000Z",
			appearance: SAMPLE_APPEARANCE,
		});
		const mockFetch = vi.fn().mockResolvedValue(
			new Response(presetJson, {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);

		const preset = await downloadMarketTemplate("tpl_002", {
			baseUrl: "https://example.workers.dev",
			fetchFn: mockFetch,
		});

		expect(preset.name).toBe("极简无框直出");
		expect(preset.appearance.padding).toBe(50);
	});

	it("publishes a serialized template preset and returns metadata", async () => {
		const mockFetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					ok: true,
					id: "abc123456789",
					template: {
						id: "abc123456789",
						name: "3D 通透高光",
						category: "tech",
						tags: ["3d"],
						downloads: 0,
						createdAt: "2026-12-08T12:00:00.000Z",
					},
				}),
				{ status: 201, headers: { "Content-Type": "application/json" } },
			),
		);

		const published = await publishMarketTemplate(
			{
				name: "3D 通透高光",
				appearance: SAMPLE_APPEARANCE,
				template: { category: "tech", tags: ["3d"] },
			},
			{ baseUrl: "https://example.workers.dev", fetchFn: mockFetch },
		);

		expect(published.id).toBe("abc123456789");
		const [, init] = mockFetch.mock.calls[0];
		const sentBody = JSON.parse(String(init?.body));
		expect(sentBody.format).toBe(STYLE_PRESET_FORMAT);
		expect(sentBody.name).toBe("3D 通透高光");
	});
});

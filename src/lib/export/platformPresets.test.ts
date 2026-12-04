import { describe, expect, it } from "vitest";
import {
	getPlatformPreset,
	isDurationOverPlatformLimit,
	PLATFORM_PRESETS,
} from "./platformPresets";

describe("platformPresets", () => {
	it("configures Xiaohongshu preset with 3:4, 1080p (good), 60fps, and 300s advisory limit", () => {
		const preset = getPlatformPreset("xiaohongshu");
		expect(preset.aspectRatio).toBe("3:4");
		expect(preset.quality).toBe("good");
		expect(preset.fps).toBe(60);
		expect(preset.recommendedMaxDurationSec).toBe(300);
		expect(isDurationOverPlatformLimit(301, preset)).toBe(true);
		expect(isDurationOverPlatformLimit(300, preset)).toBe(false);
	});

	it("configures Bilibili preset with 16:9, 1080p (good), 60fps, and no duration cap", () => {
		const preset = getPlatformPreset("bilibili");
		expect(preset.aspectRatio).toBe("16:9");
		expect(preset.quality).toBe("good");
		expect(preset.fps).toBe(60);
		expect(preset.recommendedMaxDurationSec).toBeUndefined();
		expect(isDurationOverPlatformLimit(3600, preset)).toBe(false);
	});

	it("configures Douyin preset with 9:16, 1080p (good), 60fps, and 180s advisory limit", () => {
		const preset = getPlatformPreset("douyin");
		expect(preset.aspectRatio).toBe("9:16");
		expect(preset.quality).toBe("good");
		expect(preset.fps).toBe(60);
		expect(preset.recommendedMaxDurationSec).toBe(180);
		expect(isDurationOverPlatformLimit(181, preset)).toBe(true);
		expect(isDurationOverPlatformLimit(120, preset)).toBe(false);
	});

	it("exposes exactly the three launch platforms", () => {
		expect(PLATFORM_PRESETS.map((p) => p.id)).toEqual(["xiaohongshu", "bilibili", "douyin"]);
	});
});

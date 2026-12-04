import type { ExportQuality, Mp4FrameRate } from "@/lib/exporter/types";
import type { AspectRatio } from "@/utils/aspectRatioUtils";

export type PlatformId = "xiaohongshu" | "bilibili" | "douyin";

export interface PlatformPreset {
	id: PlatformId;
	/** Reuses existing AspectRatio type without introducing a new ratio enum. */
	aspectRatio: AspectRatio;
	quality: ExportQuality;
	fps: Mp4FrameRate;
	/** Advisory duration cap in seconds; never trims content. */
	recommendedMaxDurationSec?: number;
}

export const PLATFORM_PRESETS: readonly PlatformPreset[] = [
	{
		id: "xiaohongshu",
		aspectRatio: "3:4",
		quality: "good",
		fps: 60,
		recommendedMaxDurationSec: 300,
	},
	{
		id: "bilibili",
		aspectRatio: "16:9",
		quality: "good",
		fps: 60,
	},
	{
		id: "douyin",
		aspectRatio: "9:16",
		quality: "good",
		fps: 60,
		recommendedMaxDurationSec: 180,
	},
] as const;

export function getPlatformPreset(id: PlatformId): PlatformPreset {
	const found = PLATFORM_PRESETS.find((preset) => preset.id === id);
	if (!found) {
		throw new Error(`Unknown platform preset: ${id}`);
	}
	return found;
}

export function isDurationOverPlatformLimit(durationSec: number, preset: PlatformPreset): boolean {
	if (
		typeof preset.recommendedMaxDurationSec !== "number" ||
		!Number.isFinite(durationSec) ||
		durationSec <= 0
	) {
		return false;
	}
	return durationSec > preset.recommendedMaxDurationSec;
}

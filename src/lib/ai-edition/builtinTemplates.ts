import type {
	StylePresetAppearance,
	StylePresetTemplateCategory,
	StylePresetTemplateMeta,
} from "./stylePresets";
import { factoryStylePresetAppearance } from "./stylePresetsEditor";

export interface BuiltInStyleTemplate {
	id: string;
	nameZh: string;
	nameEn: string;
	template: StylePresetTemplateMeta;
	appearance: StylePresetAppearance;
}

export function templateCategoryLabel(
	category: StylePresetTemplateCategory,
	isZh: boolean,
): string {
	switch (category) {
		case "guofeng":
			return isZh ? "国风" : "Ink";
		case "tech":
			return isZh ? "科技" : "Tech";
		case "minimal":
			return isZh ? "极简" : "Minimal";
		case "education":
			return isZh ? "教学" : "Edu";
	}
}

export function getBuiltInStyleTemplates(): BuiltInStyleTemplate[] {
	const base = factoryStylePresetAppearance();
	return [
		{
			id: "builtin-ink-classic",
			nameZh: "水墨经典",
			nameEn: "Ink Classic",
			template: {
				category: "guofeng",
				tags: ["guofeng", "ink", "paper"],
				recommendedPlatforms: ["xiaohongshu", "bilibili"],
			},
			appearance: {
				...base,
				wallpaper: "linear-gradient(135deg, #e7dfd3 0%, #c8bca8 50%, #9b8f7d 100%)",
				wallpaperMotion: "none",
				frame: "window",
				frameTheme: "dark",
				borderRadius: 16,
				padding: 18,
				shadowIntensity: 0.72,
				backgroundBlur: 0.15,
			},
		},
		{
			id: "builtin-tech-dark",
			nameZh: "极客暗夜",
			nameEn: "Tech Dark",
			template: {
				category: "tech",
				tags: ["tech", "dark", "product-demo"],
				recommendedPlatforms: ["bilibili"],
			},
			appearance: {
				...base,
				wallpaper: "linear-gradient(135deg, #090d16 0%, #111827 55%, #1e293b 100%)",
				wallpaperMotion: "drift",
				frame: "monitor",
				frameTheme: "dark",
				borderRadius: 14,
				padding: 16,
				shadowIntensity: 0.8,
				backgroundBlur: 0.2,
			},
		},
		{
			id: "builtin-minimal-light",
			nameZh: "极简留白",
			nameEn: "Minimal White",
			template: {
				category: "minimal",
				tags: ["minimal", "clean", "portrait"],
				recommendedPlatforms: ["xiaohongshu", "douyin"],
			},
			appearance: {
				...base,
				wallpaper: "linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)",
				wallpaperMotion: "none",
				frame: "none",
				frameTheme: "light",
				borderRadius: 20,
				padding: 20,
				shadowIntensity: 0.45,
				backgroundBlur: 0,
			},
		},
		{
			id: "builtin-edu-clean",
			nameZh: "教学演示",
			nameEn: "Tutorial Clean",
			template: {
				category: "education",
				tags: ["education", "tutorial", "pip"],
				recommendedPlatforms: ["bilibili"],
			},
			appearance: {
				...base,
				wallpaper: "linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%)",
				wallpaperMotion: "none",
				frame: "laptop",
				frameTheme: "light",
				borderRadius: 14,
				padding: 16,
				shadowIntensity: 0.6,
				webcamLayoutPreset: "picture-in-picture",
			},
		},
	];
}

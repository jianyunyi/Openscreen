export type RailSection = "home" | "projects" | "media" | "record" | "ai" | "settings" | "help";

export type GenerationMode = "ai" | "video";

export type AspectFormat = "9:16" | "3:4" | "1:1" | "4:3" | "16:9";

export type QualityTier = "720p" | "1080p" | "4K · 专业版";

export type CanvasTool = "select" | "text" | "layers" | "bookmark";

export interface StyleOption {
	id: string;
	label: string;
	cssFilter: string;
	promptHint: string;
	padding?: number;
	borderRadius?: number;
	shadowIntensity?: number;
}

export interface FilterOption {
	id: string;
	label: string;
	thumbFilter: string;
	canvasFilter: string;
	backgroundBlur?: number;
	isDefaultSoft?: boolean;
}

export interface MomoVideoClip {
	id: string;
	title: string;
	startSec: number;
	durationSec: number;
	thumbnail: string;
	thumbnails?: string[];
	videoUrl?: string;
	styleId: string;
	script: string;
}

export interface MomoAudioClip {
	id: string;
	title: string;
	startSec: number;
	durationSec: number;
	waveSeed: number;
	audioUrl?: string;
}

export interface MomoOverlayClip {
	id: string;
	kind: "Text" | "Effect" | "Filter";
	label: string;
	startSec: number;
	durationSec: number;
	effectKey?: "text" | "blur" | "bright-summer";
}

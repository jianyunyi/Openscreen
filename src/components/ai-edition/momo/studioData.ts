import avatarImg from "@/assets/momo/avatar.jpg";
import heroImg from "@/assets/momo/hero.jpg";
import meadowImg from "@/assets/momo/meadow.jpg";
import twilightImg from "@/assets/momo/twilight.jpg";
import type {
	FilterOption,
	MomoAudioClip,
	MomoOverlayClip,
	MomoVideoClip,
	StyleOption,
} from "./types";

export const MOMO_ASSETS = {
	knittedHero: heroImg,
	knittedMeadow: meadowImg,
	knittedTwilight: twilightImg,
	knittedAvatar: avatarImg,
} as const;

export const STYLE_OPTIONS: StyleOption[] = [
	{
		id: "movie-90s",
		label: "90s 胶片质感",
		cssFilter: "contrast(1.08) saturate(0.88) sepia(0.16)",
		promptHint: "温润胶片颗粒与暗部质感",
		padding: 40,
		borderRadius: 10,
		shadowIntensity: 0.6,
	},
	{
		id: "origami-frame",
		label: "折纸寻景画框",
		cssFilter: "none",
		promptHint: "纸雀默认立体画框与柔和投影",
		padding: 50,
		borderRadius: 18,
		shadowIntensity: 0.72,
	},
	{
		id: "realistic-3d",
		label: "3D 通透高光",
		cssFilter: "contrast(1.12) saturate(1.18) brightness(1.03)",
		promptHint: "立体高反差产品演示风",
		padding: 64,
		borderRadius: 26,
		shadowIntensity: 0.85,
	},
	{
		id: "clean-flat",
		label: "极简无框直出",
		cssFilter: "contrast(1.04) saturate(1.06)",
		promptHint: "无边距紧凑录屏展示",
		padding: 0,
		borderRadius: 0,
		shadowIntensity: 0,
	},
	{
		id: "live-sketch",
		label: "黑白素描聚焦",
		cssFilter: "grayscale(0.75) contrast(1.25) brightness(1.04)",
		promptHint: "低饱和聚光重点演示",
		padding: 34,
		borderRadius: 12,
		shadowIntensity: 0.5,
	},
];

export const FILTER_OPTIONS: FilterOption[] = [
	{
		id: "soft-blur",
		label: "柔焦景深",
		thumbFilter: "blur(3.5px) brightness(0.88)",
		canvasFilter: "contrast(1.02) saturate(1.03)",
		backgroundBlur: 0.35,
		isDefaultSoft: true,
	},
	{
		id: "silver-bw",
		label: "银盐黑白",
		thumbFilter: "grayscale(1) contrast(1.18)",
		canvasFilter: "grayscale(1) contrast(1.15)",
		backgroundBlur: 0,
	},
	{
		id: "vivid-night",
		label: "夜幕星光",
		thumbFilter: "contrast(1.12) saturate(1.28) brightness(0.95)",
		canvasFilter: "contrast(1.1) saturate(1.22) hue-rotate(-4deg)",
		backgroundBlur: 0.15,
	},
	{
		id: "soft-mono",
		label: "哑光胶片",
		thumbFilter: "grayscale(0.92) brightness(1.06) contrast(0.95)",
		canvasFilter: "grayscale(0.88) brightness(1.05) contrast(0.96)",
		backgroundBlur: 0.2,
	},
];

export const DEMO_VIDEO_CLIPS: MomoVideoClip[] = [
	{
		id: "v-1",
		title: "产品开场录屏",
		startSec: 0,
		durationSec: 17,
		thumbnail: MOMO_ASSETS.knittedMeadow,
		styleId: "origami-frame",
		script: "展示桌面端主界面与核心交互入口。",
	},
	{
		id: "v-2",
		title: "AI 智能剪辑演示",
		startSec: 18,
		durationSec: 20,
		thumbnail: MOMO_ASSETS.knittedHero,
		styleId: "origami-frame",
		script: "自动识别口误气口并在点击处自动平滑缩放聚焦。",
	},
	{
		id: "v-3",
		title: "多轨成片导出",
		startSec: 39,
		durationSec: 19,
		thumbnail: MOMO_ASSETS.knittedTwilight,
		styleId: "origami-frame",
		script: "叠加画中画摄像头、背景音乐与双语字幕导出成片。",
	},
];

export const DEMO_AUDIO_CLIPS: MomoAudioClip[] = [
	{ id: "a-1", title: "轻快开场音效", startSec: 0, durationSec: 19, waveSeed: 1 },
	{ id: "a-2", title: "解说主音轨", startSec: 20, durationSec: 20, waveSeed: 2 },
	{ id: "a-3", title: "环境背景配乐", startSec: 41, durationSec: 20, waveSeed: 3 },
];

export const DEMO_OVERLAY_CLIPS: MomoOverlayClip[] = [
	{
		id: "o-1",
		kind: "Text",
		label: "纸雀 · 一键生成智能演示片",
		startSec: 11,
		durationSec: 13,
		effectKey: "text",
	},
	{
		id: "o-2",
		kind: "Effect",
		label: "高斯景深缩放",
		startSec: 25,
		durationSec: 11,
		effectKey: "blur",
	},
	{
		id: "o-3",
		kind: "Filter",
		label: "晴朗高光滤镜",
		startSec: 47,
		durationSec: 24,
		effectKey: "bright-summer",
	},
];

export const AI_SAMPLE_PROMPTS = [
	"删除所有长时间停顿与口误气口，保留紧凑节奏。",
	"在每次鼠标关键点击处自动添加平滑放大运镜。",
	"为当前录屏生成精准双语字幕并统一圆角阴影画框。",
];

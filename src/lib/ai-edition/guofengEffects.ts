import type {
	AxcutAnnotationRegion,
	AxcutDocument,
	AxcutShaderEffect,
	AxcutShaderEffectRange,
	AxcutShaderEffectValue,
} from "./schema";
import { SHADER_EFFECT_CONTRACT } from "./shaderEffects";

export const GUOFENG_INK_OUTLINE_ID = "zhique-fx-ink-outline";
export const GUOFENG_PAPER_TEXTURE_ID = "zhique-fx-paper-texture";

export const INK_OUTLINE_WGSL = `fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = frame(uv);
    let step_px = fx_px(1.0 + params.spread * 3.0);
    let dx = vec2<f32>(step_px / max(ctx.aspect, 0.001), 0.0);
    let dy = vec2<f32>(0.0, step_px);

    let luma_w = vec3<f32>(0.299, 0.587, 0.114);
    let l0 = dot(frame(uv + dx).rgb, luma_w);
    let l1 = dot(frame(uv - dx).rgb, luma_w);
    let l2 = dot(frame(uv + dy).rgb, luma_w);
    let l3 = dot(frame(uv - dy).rgb, luma_w);
    let edge = clamp((abs(l0 - l1) + abs(l2 - l3)) * 2.8, 0.0, 1.0);

    let ink = vec3<f32>(0.09, 0.08, 0.07);
    let inked = mix(c.rgb, ink, edge * params.strength);

    let edge_dist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    let margin_mask = 1.0 - smoothstep(0.0, max(params.margin, 0.0001), edge_dist);
    let paper = vec3<f32>(0.96, 0.94, 0.90);
    let out_rgb = mix(inked, paper, margin_mask * select(0.0, 0.85, params.margin > 0.001));
    return vec4<f32>(out_rgb, c.a);
}
`;

export const PAPER_TEXTURE_WGSL = `fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = frame(uv);
    let px = vec2<u32>(clamp(uv * ctx.resolution, vec2<f32>(0.0), ctx.resolution - vec2<f32>(1.0)));
    let n = fx_hash(px) - 0.5;
    let fiber = sin(uv.y * ctx.resolution.y * 0.45) * 0.18 + sin(uv.x * ctx.resolution.x * 0.25) * 0.12;
    let paper_base = mix(vec3<f32>(0.95, 0.92, 0.86), vec3<f32>(0.84, 0.79, 0.70), params.tone);
    let textured = clamp(paper_base + vec3<f32>(n * params.grain * 0.24 + fiber * params.grain * 0.08), vec3<f32>(0.0), vec3<f32>(1.0));
    let out_rgb = mix(c.rgb, c.rgb * textured * 1.06, params.opacity);
    return vec4<f32>(out_rgb, c.a);
}
`;

export const GUOFENG_INK_OUTLINE_EFFECT: AxcutShaderEffect = {
	id: GUOFENG_INK_OUTLINE_ID,
	name: "水墨描边",
	description: "基于边缘检测与墨色扩散的国风描边效果，支持留白调节。",
	contract: SHADER_EFFECT_CONTRACT,
	code: INK_OUTLINE_WGSL,
	params: [
		{ name: "strength", label: "强度", type: "number", min: 0, max: 1, default: 0.75 },
		{ name: "spread", label: "扩散", type: "number", min: 0, max: 1, default: 0.4 },
		{ name: "margin", label: "留白", type: "number", min: 0, max: 0.3, default: 0.06 },
	],
	origin: "user",
	cost: { tier: "light", frameReads: 5 },
};

export const GUOFENG_PAPER_TEXTURE_EFFECT: AxcutShaderEffect = {
	id: GUOFENG_PAPER_TEXTURE_ID,
	name: "纸张纹理",
	description: "程序化宣纸纹理叠加，支持颗粒、明暗与透明度调节。",
	contract: SHADER_EFFECT_CONTRACT,
	code: PAPER_TEXTURE_WGSL,
	params: [
		{ name: "grain", label: "颗粒", type: "number", min: 0, max: 1, default: 0.45 },
		{ name: "tone", label: "明暗", type: "number", min: 0, max: 1, default: 0.35 },
		{ name: "opacity", label: "透明度", type: "number", min: 0, max: 0.6, default: 0.22 },
	],
	origin: "user",
	cost: { tier: "light", frameReads: 1 },
};

export const GUOFENG_EFFECTS: readonly AxcutShaderEffect[] = [
	GUOFENG_INK_OUTLINE_EFFECT,
	GUOFENG_PAPER_TEXTURE_EFFECT,
];

export type GuofengEffectId = typeof GUOFENG_INK_OUTLINE_ID | typeof GUOFENG_PAPER_TEXTURE_ID;

export function findGuofengEffect(effectId: GuofengEffectId): AxcutShaderEffect {
	return effectId === GUOFENG_INK_OUTLINE_ID
		? GUOFENG_INK_OUTLINE_EFFECT
		: GUOFENG_PAPER_TEXTURE_EFFECT;
}

/**
 * Downgrades parameters on CPU / low-end devices and emits a diagnostic warning
 * so export stays responsive without crashing.
 */
export function resolveEffectValuesForHardware(
	effect: AxcutShaderEffect,
	options: {
		isCpuCompositor?: boolean;
		values?: Record<string, AxcutShaderEffectValue>;
	} = {},
): Record<string, AxcutShaderEffectValue> {
	const merged: Record<string, AxcutShaderEffectValue> = {};
	for (const param of effect.params) {
		merged[param.name] = options.values?.[param.name] ?? param.default;
	}
	if (options.isCpuCompositor) {
		console.warn(
			`[guofeng-fx] CPU/low-end compositor active, applying lightweight profile for ${effect.id}`,
		);
		if (typeof merged.spread === "number") {
			merged.spread = Math.min(merged.spread, 0.2);
		}
		if (typeof merged.grain === "number") {
			merged.grain = Math.min(merged.grain, 0.25);
		}
	}
	return merged;
}

export function withGuofengEffect(
	document: AxcutDocument,
	effectId: GuofengEffectId,
	options: {
		startMs: number;
		endMs: number;
		isCpuCompositor?: boolean;
		values?: Record<string, AxcutShaderEffectValue>;
		rangeId?: string;
	},
): AxcutDocument {
	const effect = findGuofengEffect(effectId);
	const values = resolveEffectValuesForHardware(effect, {
		isCpuCompositor: options.isCpuCompositor,
		values: options.values,
	});
	const existingDefs = document.shaderEffects ?? [];
	const hasDef = existingDefs.some((e) => e.id === effect.id);
	const nextDefs = hasDef ? existingDefs : [...existingDefs, effect];

	const startMs = Math.max(0, options.startMs);
	const endMs = Math.max(startMs, options.endMs);
	// Two shader effect ranges cannot overlap in time: strip overlapping Guofeng ranges first.
	const nonOverlapping = (document.shaderEffectRanges ?? []).filter(
		(r) => r.endMs <= startMs || r.startMs >= endMs,
	);
	const nextRange: AxcutShaderEffectRange = {
		id: options.rangeId ?? `fxr_${effect.id}_${startMs}`,
		startMs,
		endMs,
		effectId: effect.id,
		values,
		target: "image",
	};
	return {
		...document,
		shaderEffects: nextDefs,
		shaderEffectRanges: [...nonOverlapping, nextRange],
	};
}

export function withoutGuofengEffects(document: AxcutDocument): AxcutDocument {
	const guofengIds = new Set<string>([GUOFENG_INK_OUTLINE_ID, GUOFENG_PAPER_TEXTURE_ID]);
	const nextRanges = (document.shaderEffectRanges ?? []).filter((r) => !guofengIds.has(r.effectId));
	const nextEffects = (document.shaderEffects ?? []).filter((e) => !guofengIds.has(e.id));
	return {
		...document,
		...(document.shaderEffects !== undefined ? { shaderEffects: nextEffects } : {}),
		...(document.shaderEffectRanges !== undefined ? { shaderEffectRanges: nextRanges } : {}),
	};
}

export type SealStyle = "zhuwen" | "baiwen";
export type SealPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left";
export type SealSize = "sm" | "md" | "lg";

const SEAL_POSITION_COORDS: Record<SealPosition, { x: number; y: number }> = {
	"bottom-right": { x: 86, y: 82 },
	"bottom-left": { x: 6, y: 82 },
	"top-right": { x: 86, y: 6 },
	"top-left": { x: 6, y: 6 },
};

const SEAL_BOX_DIMS: Record<SealSize, { width: number; height: number; fontSize: number }> = {
	sm: { width: 6, height: 10, fontSize: 16 },
	md: { width: 8, height: 14, fontSize: 22 },
	lg: { width: 10, height: 18, fontSize: 28 },
};

/**
 * Creates a traditional Chinese seal annotation (`朱文` red-on-cream or `白文` white-on-red)
 * using the existing `AnnotationRegion` model and shipped `Lora` font.
 */
export function createSealAnnotation(options: {
	id?: string;
	text?: string;
	style?: SealStyle;
	position?: SealPosition;
	size?: SealSize;
	startMs: number;
	endMs: number;
	zIndex?: number;
}): AxcutAnnotationRegion {
	const style = options.style ?? "zhuwen";
	const position = SEAL_POSITION_COORDS[options.position ?? "bottom-right"];
	const dims = SEAL_BOX_DIMS[options.size ?? "md"];
	const cleanText = (options.text ?? "纸雀印").trim() || "纸雀印";
	const isZhuwen = style === "zhuwen";

	return {
		id: options.id ?? `seal_${Math.round(options.startMs)}`,
		startMs: Math.max(0, options.startMs),
		endMs: Math.max(options.startMs, options.endMs),
		type: "text",
		content: cleanText,
		textContent: cleanText,
		space: "frame",
		position,
		size: { width: dims.width, height: dims.height },
		style: {
			color: isZhuwen ? "#b91c1c" : "#ffffff",
			backgroundColor: isZhuwen ? "#fbf5ea" : "#b91c1c",
			fontSize: dims.fontSize,
			fontFamily: "Lora",
			fontWeight: "bold",
			fontStyle: "normal",
			textDecoration: "none",
			textAlign: "center",
		},
		zIndex: options.zIndex ?? 10,
	};
}

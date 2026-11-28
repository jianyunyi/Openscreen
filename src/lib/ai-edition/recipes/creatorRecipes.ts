import { DEFAULT_TEXT_PLATE } from "../annotations/background";
import { fitTextInFrame } from "../annotations/placement";
import { patchCaptionSettings } from "../captions/settings";
import { createId } from "../document/ids";
import { resolveAspectRatioValue } from "../document/outputFormat";
import type { AxcutAnnotationRegion, AxcutDocument } from "../schema";
import { applySettingsPatch } from "../store/settingsPatch";
import { appendAutoZoomSuggestions } from "../timeline/apply-auto-zooms";
import { breatheCut, mergeCloseCuts } from "../timeline/cut-breath";
import { anchorRegionsWithDerivedMs } from "../timeline/timelineMap";
import { trimAppliesToClip } from "../timeline/trim-mapping";
import type { ZoomDepth } from "../timeline/zoom-scale";
import type { AutoZoomSuggestion } from "../timeline/zoom-suggestions";

export type CreatorRecipeId =
	| "xiaohongshu-9-16"
	| "xiaohongshu-3-4"
	| "douyin-9-16-3d"
	| "bilibili-16-9"
	| "product-launch-3d";

export type CreatorRecipeAspectRatio = "9:16" | "3:4" | "16:9";

export interface ApplyCreatorRecipeOptions {
	/** Optional auto-zoom suggestions collected from cursor telemetry. */
	autoZoomSuggestions?: AutoZoomSuggestion[];
	/** Optional custom hook banner text for recipes that add an intro title. */
	bannerTitle?: string;
}

export interface CreatorRecipeResult {
	document: AxcutDocument;
	addedSilenceTrims: number;
	addedAutoZooms: number;
	addedTitleAnnotation: boolean;
	aspectRatio: CreatorRecipeAspectRatio;
}

/**
 * Deterministically cuts long silence segments across all clips in the document
 * using the exact breath + frame-gap merge rules as the agent's `addTrim` tool.
 */
function cutLongSilences(
	document: AxcutDocument,
	minSilenceSec: number,
): { document: AxcutDocument; addedCount: number } {
	let current = document;
	let addedCount = 0;

	const transcripts = [...current.transcripts];
	if (current.transcript && !transcripts.some((t) => t.assetId === current.transcript?.assetId)) {
		transcripts.push(current.transcript);
	}

	for (const transcript of transcripts) {
		const assetId = transcript.assetId;
		const asset = current.assets.find((a) => a.id === assetId);
		if (!asset) continue;

		const silenceSegments = transcript.segments.filter(
			(seg) =>
				seg.kind === "silence" &&
				Number.isFinite(seg.startSec) &&
				Number.isFinite(seg.endSec) &&
				seg.endSec - seg.startSec >= minSilenceSec,
		);

		for (const silence of silenceSegments) {
			const coveringClips = current.timeline.clips.filter(
				(c) =>
					c.assetId === assetId &&
					silence.endSec > c.sourceStartSec &&
					silence.startSec < (c.sourceEndSec ?? Number.POSITIVE_INFINITY),
			);
			if (coveringClips.length !== 1) continue;
			const clip = coveringClips[0];
			const clipEnd = clip.sourceEndSec ?? asset.durationSec ?? Number.POSITIVE_INFINITY;

			let startSec = Math.max(clip.sourceStartSec, silence.startSec);
			let endSec = Math.min(clipEnd, silence.endSec);
			if (endSec - startSec < minSilenceSec) continue;

			const siblings = current.timeline.trimRanges.filter((t) => trimAppliesToClip(t, clip));
			// Skip if already overlapped by an existing trim on this clip
			if (siblings.some((t) => startSec < t.endSec && endSec > t.startSec)) {
				continue;
			}

			const words = (transcript.words ?? [])
				.filter((w) => w.source !== "synth")
				.map((w) => {
					const mid = (w.startSec + w.endSec) / 2;
					const inClip = mid >= clip.sourceStartSec && mid < clipEnd;
					const cut = siblings.some((t) => mid >= t.startSec && mid < t.endSec);
					return { startSec: w.startSec, endSec: w.endSec, kept: inClip && !cut };
				});

			({ startSec, endSec } = mergeCloseCuts(
				breatheCut({ startSec, endSec }, words),
				siblings,
				asset.video?.fps,
			));

			if (endSec <= startSec) continue;

			const trim = {
				id: createId("trim"),
				assetId,
				clipId: clip.id,
				startSec,
				endSec,
				reason: "auto-silence-cut",
				origin: "agent" as const,
			};

			current = {
				...current,
				timeline: {
					...current.timeline,
					trimRanges: [...current.timeline.trimRanges, trim],
				},
			};
			addedCount += 1;
		}
	}

	return { document: current, addedCount };
}

/**
 * Places a top hook title banner across the first 5 seconds of the timeline if
 * no top frame-space text annotation already exists in that window.
 */
function ensureIntroHookTitle(
	document: AxcutDocument,
	titleText: string,
	aspectValue: number,
	positionY = 12,
): { document: AxcutDocument; added: boolean } {
	if (document.timeline.clips.length === 0) {
		return { document, added: false };
	}
	const trimmedTitle = titleText.trim();
	if (!trimmedTitle) {
		return { document, added: false };
	}

	const timelineEndSec = Math.max(0, ...document.timeline.clips.map((c) => c.timelineEndSec));
	const endMs = Math.min(5000, Math.round(timelineEndSec * 1000));
	if (endMs <= 200) {
		return { document, added: false };
	}

	const alreadyHasTopHook = document.annotations.some(
		(a) => a.type === "text" && a.startMs < endMs && a.endMs > 0 && a.position.y < 28,
	);
	if (alreadyHasTopHook) {
		return { document, added: false };
	}

	const zIndex = Math.max(0, ...document.annotations.map((a) => a.zIndex)) + 1;
	const baseRegion: AxcutAnnotationRegion = {
		id: createId("ann"),
		startMs: 0,
		endMs,
		type: "text",
		space: "frame",
		content: trimmedTitle,
		textContent: trimmedTitle,
		position: { x: 50, y: positionY },
		size: { width: 0, height: 0 },
		style: {
			color: "#ffffff",
			backgroundColor: DEFAULT_TEXT_PLATE,
			fontSize: 48,
			fontFamily: "Inter",
			fontWeight: "bold",
			fontStyle: "normal",
			textDecoration: "none",
			textAlign: "center",
			textAnimation: "none",
		},
		zIndex,
	};

	const fitted = fitTextInFrame(baseRegion, aspectValue);
	const anchored = anchorRegionsWithDerivedMs([fitted], document.timeline.clips, () =>
		createId("ann"),
	) as AxcutAnnotationRegion[];

	if (anchored.length === 0) {
		return { document, added: false };
	}

	return {
		document: {
			...document,
			annotations: [...document.annotations, ...anchored],
		},
		added: true,
	};
}

interface CreatorRecipeSpec {
	aspectRatio: CreatorRecipeAspectRatio;
	settings: Parameters<typeof applySettingsPatch>[1];
	minSilenceSec: number;
	/** Minimum zoom depth floor applied to portrait auto-zoom suggestions for legibility. */
	minZoomDepth?: ZoomDepth;
	enable3dZoomRotation?: boolean;
	caption: Parameters<typeof patchCaptionSettings>[1];
	introHook?: {
		defaultTitle: string;
		positionY: number;
	};
}

const CREATOR_RECIPE_SPECS: Record<CreatorRecipeId, CreatorRecipeSpec> = {
	"xiaohongshu-9-16": {
		aspectRatio: "9:16",
		settings: {
			aspectRatio: "9:16",
			padding: 28,
			borderRadius: 20,
			shadowIntensity: 0.55,
			backgroundBlur: 0.3,
		},
		minSilenceSec: 0.8,
		minZoomDepth: 4,
		caption: {
			enabled: true,
			anchorV: "bottom",
			anchorH: "center",
			insetY: 22,
			fontSize: 52,
			fontWeight: "bold",
			backgroundEnabled: true,
		},
		introHook: {
			defaultTitle: "30秒实操干货教程",
			positionY: 8,
		},
	},
	"xiaohongshu-3-4": {
		aspectRatio: "3:4",
		settings: {
			aspectRatio: "3:4",
			padding: 32,
			borderRadius: 16,
			shadowIntensity: 0.55,
			backgroundBlur: 0.15,
		},
		minSilenceSec: 0.8,
		minZoomDepth: 4,
		caption: {
			enabled: true,
			anchorV: "bottom",
			anchorH: "center",
			insetY: 15,
			fontSize: 48,
			fontWeight: "bold",
			backgroundEnabled: true,
		},
	},
	"douyin-9-16-3d": {
		aspectRatio: "9:16",
		settings: {
			aspectRatio: "9:16",
			padding: 30,
			borderRadius: 20,
			shadowIntensity: 0.7,
			backgroundBlur: 0.3,
			wallpaperMotion: "aurora",
			depthOfField: true,
			motionBlurAmount: 0.35,
		},
		minSilenceSec: 0.8,
		minZoomDepth: 4,
		enable3dZoomRotation: true,
		caption: {
			enabled: true,
			anchorV: "bottom",
			anchorH: "center",
			insetY: 22,
			fontSize: 52,
			fontWeight: "bold",
			backgroundEnabled: true,
		},
		introHook: {
			defaultTitle: "30秒实操干货教程",
			positionY: 8,
		},
	},
	"bilibili-16-9": {
		aspectRatio: "16:9",
		settings: {
			aspectRatio: "16:9",
			padding: 34,
			borderRadius: 18,
			shadowIntensity: 0.6,
		},
		minSilenceSec: 1.0,
		caption: {
			enabled: true,
			anchorV: "bottom",
			anchorH: "center",
			insetY: 8,
			fontSize: 44,
			fontWeight: "bold",
			backgroundEnabled: true,
		},
	},
	"product-launch-3d": {
		aspectRatio: "16:9",
		settings: {
			aspectRatio: "16:9",
			padding: 46,
			borderRadius: 22,
			shadowIntensity: 0.75,
			wallpaperMotion: "aurora",
			depthOfField: true,
			motionBlurAmount: 0.4,
		},
		minSilenceSec: 0.9,
		enable3dZoomRotation: true,
		caption: {
			enabled: true,
			anchorV: "bottom",
			anchorH: "center",
			insetY: 8,
			fontSize: 44,
			fontWeight: "bold",
			backgroundEnabled: true,
		},
	},
};

/**
 * Applies a 0-token, deterministic creator recipe to an `AxcutDocument` in <10ms.
 */
export function applyCreatorRecipe(
	document: AxcutDocument,
	recipeId: CreatorRecipeId,
	options: ApplyCreatorRecipeOptions = {},
): CreatorRecipeResult {
	const spec = CREATOR_RECIPE_SPECS[recipeId];
	let current = applySettingsPatch(document, spec.settings);

	const silenceRes = cutLongSilences(current, spec.minSilenceSec);
	current = silenceRes.document;
	const addedSilenceTrims = silenceRes.addedCount;

	const rawSuggestions = options.autoZoomSuggestions ?? [];
	let addedAutoZooms = 0;
	if (rawSuggestions.length > 0) {
		const { minZoomDepth } = spec;
		const mappedSuggestions =
			minZoomDepth === undefined
				? rawSuggestions
				: rawSuggestions.map((s) => (s.depth >= minZoomDepth ? s : { ...s, depth: minZoomDepth }));
		const beforeZooms = current.zoomRanges.length;
		current = appendAutoZoomSuggestions(current, mappedSuggestions);
		addedAutoZooms = Math.max(0, current.zoomRanges.length - beforeZooms);
	}

	// Enhance zoom ranges with alternating 3D perspective rotation presets when unset
	if (spec.enable3dZoomRotation && current.zoomRanges.length > 0) {
		current = {
			...current,
			zoomRanges: current.zoomRanges.map((z, idx) => ({
				...z,
				rotationPreset: z.rotationPreset ?? (idx % 2 === 0 ? "left" : "right"),
			})),
		};
	}

	const aspectVal = resolveAspectRatioValue(current, spec.aspectRatio);
	current = patchCaptionSettings(current, spec.caption, aspectVal);

	let addedTitleAnnotation = false;
	if (spec.introHook) {
		const defaultHook =
			options.bannerTitle?.trim() ||
			(current.project.title && current.project.title !== "Untitled project"
				? current.project.title
				: spec.introHook.defaultTitle);
		const hookRes = ensureIntroHookTitle(current, defaultHook, aspectVal, spec.introHook.positionY);
		current = hookRes.document;
		addedTitleAnnotation = hookRes.added;
	}

	return {
		document: current,
		addedSilenceTrims,
		addedAutoZooms,
		addedTitleAnnotation,
		aspectRatio: spec.aspectRatio,
	};
}

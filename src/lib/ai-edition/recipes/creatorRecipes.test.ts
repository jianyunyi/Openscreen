import { describe, expect, it } from "vitest";
import { getCaptionSettings } from "../captions/settings";
import { createEmptyDocument } from "../schema";
import { getEditorSettings } from "../store/editorSettings";
import { applyCreatorRecipe } from "./creatorRecipes";

function makeSampleDocument() {
	const doc = createEmptyDocument({ projectId: "proj_recipe", title: "Windows录屏快剪实操" });
	doc.assets = [
		{
			id: "asset_1",
			kind: "video",
			label: "demo.mp4",
			originalPath: "F:/demo.mp4",
			durationSec: 20,
			cameraTrack: null,
			video: { codec: "h264", width: 1920, height: 1080, fps: 60 },
		},
	];
	doc.project.primaryAssetId = "asset_1";
	doc.timeline.clips = [
		{
			id: "clip_1",
			assetId: "asset_1",
			sourceStartSec: 0,
			sourceEndSec: 20,
			timelineStartSec: 0,
			timelineEndSec: 20,
			wordRefs: [],
			origin: "user",
			reason: "full",
		},
	];
	doc.transcripts = [
		{
			assetId: "asset_1",
			language: "zh",
			segments: [
				{
					id: "s1",
					kind: "speech",
					startSec: 0.2,
					endSec: 4.0,
					text: "大家好欢迎来到录屏教程",
					wordIds: ["w1"],
				},
				{ id: "s2", kind: "silence", startSec: 4.0, endSec: 6.2, text: "", wordIds: [] },
				{
					id: "s3",
					kind: "speech",
					startSec: 6.2,
					endSec: 12.0,
					text: "点击这里即可一键成片",
					wordIds: ["w2"],
				},
				{ id: "s4", kind: "silence", startSec: 12.0, endSec: 12.85, text: "", wordIds: [] },
				{
					id: "s5",
					kind: "speech",
					startSec: 12.85,
					endSec: 19.5,
					text: "导出超清视频",
					wordIds: ["w3"],
				},
			],
			words: [
				{ id: "w1", segmentId: "s1", text: "大家好", startSec: 0.2, endSec: 4.0 },
				{ id: "w2", segmentId: "s3", text: "点击", startSec: 6.2, endSec: 12.0 },
				{ id: "w3", segmentId: "s5", text: "导出", startSec: 12.85, endSec: 19.5 },
			],
		},
	];
	return doc;
}

describe("applyCreatorRecipe", () => {
	it("applies xiaohongshu-9-16 recipe with 9:16 aspect, silence cuts >= 0.8s, boosted zoom depth, background blur, safe-area captions, and top hook title", () => {
		const doc = makeSampleDocument();
		const res = applyCreatorRecipe(doc, "xiaohongshu-9-16", {
			autoZoomSuggestions: [
				{
					span: { start: 6500, end: 9500 },
					focus: { cx: 0.4, cy: 0.6 },
					depth: 3,
				},
			],
		});

		expect(res.aspectRatio).toBe("9:16");
		expect(res.addedSilenceTrims).toBe(2); // 2.2s and 0.85s both >= 0.8s
		expect(res.addedAutoZooms).toBe(1);
		expect(res.addedTitleAnnotation).toBe(true);
		expect(res.document.zoomRanges[0].depth).toBe(4);

		const settings = getEditorSettings(res.document);
		expect(settings.aspectRatio).toBe("9:16");
		expect(settings.backgroundBlur).toBe(0.3);

		const captions = getCaptionSettings(res.document, 9 / 16);
		expect(captions.enabled).toBe(true);
		expect(captions.insetY).toBe(22);
		expect(captions.anchorV).toBe("bottom");

		expect(res.document.annotations.length).toBe(1);
		expect(res.document.annotations[0].content).toBe("Windows录屏快剪实操");
		expect(res.document.annotations[0].position.y).toBeLessThanOrEqual(8);
	});

	it("applies xiaohongshu-3-4 recipe with 3:4 aspect, background blur, boosted zoom depth, insetY 15 captions, and no hook title", () => {
		const doc = makeSampleDocument();
		const res = applyCreatorRecipe(doc, "xiaohongshu-3-4", {
			autoZoomSuggestions: [
				{
					span: { start: 6500, end: 9500 },
					focus: { cx: 0.4, cy: 0.6 },
					depth: 2,
				},
				{
					span: { start: 13000, end: 15500 },
					focus: { cx: 0.6, cy: 0.4 },
					depth: 5,
				},
			],
		});

		expect(res.aspectRatio).toBe("3:4");
		expect(res.addedSilenceTrims).toBe(2); // 2.2s and 0.85s both >= 0.8s
		expect(res.addedAutoZooms).toBe(2);
		expect(res.addedTitleAnnotation).toBe(false);
		expect(res.document.zoomRanges.map((z) => z.depth)).toEqual([4, 5]);

		const settings = getEditorSettings(res.document);
		expect(settings.aspectRatio).toBe("3:4");
		expect(settings.padding).toBe(32);
		expect(settings.borderRadius).toBe(16);
		expect(settings.backgroundBlur).toBe(0.15);

		const captions = getCaptionSettings(res.document, 3 / 4);
		expect(captions.enabled).toBe(true);
		expect(captions.insetY).toBe(15);
		expect(captions.fontSize).toBe(48);
		expect(captions.anchorV).toBe("bottom");
		expect(res.document.annotations.length).toBe(0);
	});

	it("applies douyin-9-16-3d recipe with 9:16 aspect, aurora wallpaper, 3D zoom rotation presets, boosted depth, and hook title", () => {
		const doc = makeSampleDocument();
		const res = applyCreatorRecipe(doc, "douyin-9-16-3d", {
			autoZoomSuggestions: [
				{
					span: { start: 2000, end: 4500 },
					focus: { cx: 0.3, cy: 0.3 },
					depth: 3,
				},
				{
					span: { start: 8000, end: 11000 },
					focus: { cx: 0.7, cy: 0.5 },
					depth: 3,
				},
			],
		});

		expect(res.aspectRatio).toBe("9:16");
		expect(res.addedSilenceTrims).toBe(2);
		expect(res.addedAutoZooms).toBe(2);
		expect(res.addedTitleAnnotation).toBe(true);
		expect(res.document.zoomRanges.map((z) => z.depth)).toEqual([4, 4]);
		expect(res.document.zoomRanges.map((z) => z.rotationPreset)).toEqual(["left", "right"]);

		const settings = getEditorSettings(res.document);
		expect(settings.aspectRatio).toBe("9:16");
		expect(settings.padding).toBe(30);
		expect(settings.borderRadius).toBe(20);
		expect(settings.shadowIntensity).toBe(0.7);
		expect(settings.backgroundBlur).toBe(0.3);
		expect(settings.wallpaperMotion).toBe("aurora");
		expect(settings.depthOfField).toBe(true);
		expect(settings.motionBlurAmount).toBe(0.35);

		const captions = getCaptionSettings(res.document, 9 / 16);
		expect(captions.enabled).toBe(true);
		expect(captions.insetY).toBe(22);
		expect(captions.anchorV).toBe("bottom");
		expect(res.document.annotations.length).toBe(1);
		expect(res.document.annotations[0].position.y).toBeLessThanOrEqual(8);
	});

	it("applies bilibili-16-9 recipe and only cuts silences >= 1.0s", () => {
		const doc = makeSampleDocument();
		const res = applyCreatorRecipe(doc, "bilibili-16-9");

		expect(res.aspectRatio).toBe("16:9");
		expect(res.addedSilenceTrims).toBe(1); // Only the 2.2s silence is >= 1.0s
		expect(res.addedTitleAnnotation).toBe(false);

		const settings = getEditorSettings(res.document);
		expect(settings.aspectRatio).toBe("16:9");

		const captions = getCaptionSettings(res.document, 16 / 9);
		expect(captions.enabled).toBe(true);
		expect(captions.insetY).toBe(8);
	});

	it("applies product-launch-3d recipe with aurora wallpaper motion, depth of field, and 3D zoom rotation presets", () => {
		const doc = makeSampleDocument();
		const res = applyCreatorRecipe(doc, "product-launch-3d", {
			autoZoomSuggestions: [
				{
					span: { start: 2000, end: 4500 },
					focus: { cx: 0.3, cy: 0.3 },
					depth: 3,
				},
				{
					span: { start: 8000, end: 11000 },
					focus: { cx: 0.7, cy: 0.5 },
					depth: 3,
				},
			],
		});

		const settings = getEditorSettings(res.document);
		expect(settings.aspectRatio).toBe("16:9");
		expect(settings.wallpaperMotion).toBe("aurora");
		expect(settings.depthOfField).toBe(true);
		expect(settings.motionBlurAmount).toBe(0.4);
		expect(res.document.zoomRanges.map((z) => z.rotationPreset)).toEqual(["left", "right"]);
	});
});

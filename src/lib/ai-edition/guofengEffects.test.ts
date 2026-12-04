import { describe, expect, it, vi } from "vitest";
import {
	createSealAnnotation,
	GUOFENG_EFFECTS,
	GUOFENG_INK_OUTLINE_EFFECT,
	GUOFENG_INK_OUTLINE_ID,
	GUOFENG_PAPER_TEXTURE_EFFECT,
	GUOFENG_PAPER_TEXTURE_ID,
	resolveEffectValuesForHardware,
	withGuofengEffect,
	withoutGuofengEffects,
} from "./guofengEffects";
import { annotationRegionSchema, createEmptyDocument, shaderEffectSchema } from "./schema";

describe("guofengEffects", () => {
	it("defines valid WGSL shader effects with light tier cost", () => {
		expect(GUOFENG_EFFECTS).toHaveLength(2);
		for (const fx of GUOFENG_EFFECTS) {
			const parsed = shaderEffectSchema.parse(fx);
			expect(parsed.cost?.tier).toBe("light");
			expect(parsed.code).toContain("fn effect(uv: vec2<f32>) -> vec4<f32>");
		}
	});

	it("adds and cleanly removes Guofeng effects so disabling leaves output unchanged", () => {
		const baseDoc = createEmptyDocument({
			projectId: "proj-1",
			title: "Demo",
			createdAt: "2026-12-04T00:00:00.000Z",
		});

		const withInk = withGuofengEffect(baseDoc, GUOFENG_INK_OUTLINE_ID, {
			startMs: 0,
			endMs: 5000,
		});
		expect(withInk.shaderEffects?.map((e) => e.id)).toEqual([GUOFENG_INK_OUTLINE_ID]);
		expect(withInk.shaderEffectRanges).toHaveLength(1);
		expect(withInk.shaderEffectRanges?.[0]?.effectId).toBe(GUOFENG_INK_OUTLINE_ID);

		const withPaper = withGuofengEffect(withInk, GUOFENG_PAPER_TEXTURE_ID, {
			startMs: 5000,
			endMs: 10_000,
		});
		expect(withPaper.shaderEffectRanges).toHaveLength(2);

		const disabled = withoutGuofengEffects(withPaper);
		expect(disabled.shaderEffects).toEqual([]);
		expect(disabled.shaderEffectRanges).toEqual([]);
	});

	it("downgrades heavy parameters and logs a warning on CPU/low-end compositor", () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const inkVals = resolveEffectValuesForHardware(GUOFENG_INK_OUTLINE_EFFECT, {
				isCpuCompositor: true,
				values: { strength: 0.9, spread: 0.85, margin: 0.1 },
			});
			expect(inkVals.spread).toBe(0.2);
			expect(inkVals.strength).toBe(0.9);
			expect(warnSpy).toHaveBeenCalledWith(
				expect.stringContaining("[guofeng-fx] CPU/low-end compositor active"),
			);

			const paperVals = resolveEffectValuesForHardware(GUOFENG_PAPER_TEXTURE_EFFECT, {
				isCpuCompositor: true,
				values: { grain: 0.9, tone: 0.5, opacity: 0.3 },
			});
			expect(paperVals.grain).toBe(0.25);
		} finally {
			warnSpy.mockRestore();
		}
	});

	it("creates valid zhuwen and baiwen seal annotations", () => {
		const zhuwen = createSealAnnotation({
			text: "纸雀",
			style: "zhuwen",
			position: "bottom-right",
			size: "md",
			startMs: 0,
			endMs: 4000,
		});
		expect(() => annotationRegionSchema.parse(zhuwen)).not.toThrow();
		expect(zhuwen.style.color).toBe("#b91c1c");
		expect(zhuwen.style.backgroundColor).toBe("#fbf5ea");
		expect(zhuwen.style.fontFamily).toBe("Lora");

		const baiwen = createSealAnnotation({
			text: "印",
			style: "baiwen",
			position: "top-left",
			size: "lg",
			startMs: 1000,
			endMs: 5000,
		});
		expect(() => annotationRegionSchema.parse(baiwen)).not.toThrow();
		expect(baiwen.style.color).toBe("#ffffff");
		expect(baiwen.style.backgroundColor).toBe("#b91c1c");
	});
});

import { describe, expect, it } from "vitest";
import {
	applyVocabularyHints,
	isChineseDominant,
	normalizeChinesePunctuation,
	postProcessChineseCaptionText,
	stripChineseFillers,
	wrapChineseCaptionLines,
} from "./zhPostProcess";

describe("zhPostProcess", () => {
	it("returns input unchanged when disabled", () => {
		const raw = "嗯，那个，今天我们来演示 ZhiQue 3.4,非常好用!";
		expect(postProcessChineseCaptionText(raw, { enabled: false })).toBe(raw);
		expect(postProcessChineseCaptionText(raw)).toBe(raw);
	});

	it("handles empty and whitespace-only inputs cleanly", () => {
		expect(postProcessChineseCaptionText("", { enabled: true })).toBe("");
		expect(postProcessChineseCaptionText("   \n\t  ", { enabled: true })).toBe("");
	});

	it("strips common Chinese fillers while preserving mixed English and vocabulary terms", () => {
		expect(stripChineseFillers("嗯，那个，这个 React 组件真不错")).toBe("React 组件真不错");
		expect(stripChineseFillers("啊，就是说我们需要优化导出速度")).toBe("我们需要优化导出速度");
		expect(stripChineseFillers("that's good", ["that's"])).toBe("that's good");
	});

	it("normalizes Chinese punctuation without breaking decimals or pure English", () => {
		expect(normalizeChinesePunctuation("你好,世界!这是版本3.4,对吧?")).toBe(
			"你好，世界！这是版本3.4，对吧？",
		);
		expect(normalizeChinesePunctuation("Hello, world! Version 3.4.")).toBe(
			"Hello, world! Version 3.4.",
		);
	});

	it("applies project vocabulary casing hints", () => {
		expect(applyVocabularyHints("欢迎使用 zhique 和 openscreen", ["ZhiQue", "OpenScreen"])).toBe(
			"欢迎使用 ZhiQue 和 OpenScreen",
		);
	});

	it("wraps Chinese captions by display width and prefers punctuation boundaries", () => {
		const wrapped = wrapChineseCaptionLines(
			"这是一段用于测试中文字幕断行宽度的示例文本，希望能够在合适的位置自动换行。",
			24,
		);
		const lines = wrapped.split("\n");
		expect(lines.length).toBeGreaterThanOrEqual(2);
		for (const line of lines) {
			expect(line.length).toBeGreaterThan(0);
		}
	});

	it("only enables Chinese rules when Chinese character ratio exceeds threshold", () => {
		expect(isChineseDominant("This is an English caption about ZhiQue.")).toBe(false);
		expect(isChineseDominant("这是中文与 React 混合的演示字幕")).toBe(true);

		const english = "Um, this is zhique 3.4, very fast!";
		expect(
			postProcessChineseCaptionText(english, {
				enabled: true,
				vocabulary: ["ZhiQue"],
			}),
		).toBe("Um, this is ZhiQue 3.4, very fast!");
	});
});

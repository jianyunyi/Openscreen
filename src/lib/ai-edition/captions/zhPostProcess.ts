const CJK_CHAR_RE = /[\u4e00-\u9fff]/;
const CJK_GLOBAL_RE = /[\u4e00-\u9fff]/g;

/** Common Chinese spoken filler words/phrases at clause boundaries. */
const ZH_FILLER_RE =
	/(?:^|[，,。？！?!：:\s])(嗯+|啊+|呃+|哦+|唉+|那个|这个|就是说|然后呢)(?=$|[，,。？！?!：:\s])/g;

/** Default display width cap per line (CJK char = 2, ASCII = 1). 32 units = 16 Chinese chars. */
export const DEFAULT_ZH_MAX_DISPLAY_UNITS = 32;

export interface ZhPostProcessOptions {
	enabled?: boolean;
	vocabulary?: string | readonly string[];
	maxDisplayUnits?: number;
}

function normalizeVocabulary(vocabulary?: string | readonly string[]): string[] {
	if (!vocabulary) return [];
	if (typeof vocabulary === "string") {
		return vocabulary
			.split(/[,，;\n]+/)
			.map((t) => t.trim())
			.filter(Boolean);
	}
	return vocabulary.map((t) => t.trim()).filter(Boolean);
}

export function isChineseDominant(text: string, threshold = 0.25): boolean {
	const nonSpace = text.replace(/\s+/g, "");
	if (!nonSpace) return false;
	const cjkCount = nonSpace.match(CJK_GLOBAL_RE)?.length ?? 0;
	return cjkCount / nonSpace.length >= threshold;
}

export function displayWidthOf(text: string): number {
	let width = 0;
	for (const ch of text) {
		width += CJK_CHAR_RE.test(ch) ? 2 : 1;
	}
	return width;
}

/**
 * Applies project vocabulary casing/normalization (e.g. `setVocabulary` terms)
 * so proper nouns and product names stay consistent.
 */
export function applyVocabularyHints(
	text: string,
	vocabulary?: string | readonly string[],
): string {
	const terms = normalizeVocabulary(vocabulary);
	if (!text || terms.length === 0) return text;
	let out = text;
	for (const term of terms) {
		if (term.length < 2) continue;
		const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		if (/^[A-Za-z0-9_.-]+$/.test(term)) {
			const re = new RegExp(`\\b${escaped}\\b`, "gi");
			out = out.replace(re, term);
		}
	}
	return out;
}

export function stripChineseFillers(text: string, vocabulary?: string | readonly string[]): string {
	if (!text) return "";
	const vocabSet = new Set(normalizeVocabulary(vocabulary));
	let out = text;
	// Run twice to catch consecutive fillers like "嗯，那个..."
	for (let pass = 0; pass < 2; pass++) {
		out = out.replace(ZH_FILLER_RE, (full, filler: string) => {
			if (vocabSet.has(filler)) return full;
			return full.startsWith(" ") ? " " : "";
		});
		out = out.replace(/^[，,、\s]*(就是说|然后呢)[，,、\s]*/g, (full, filler: string) =>
			vocabSet.has(filler) ? full : "",
		);
	}
	return out
		.replace(/^[，,、\s]+/g, "")
		.replace(/\s{2,}/g, " ")
		.trim();
}

export function normalizeChinesePunctuation(text: string): string {
	if (!text) return "";
	let out = text;
	// Convert ASCII punctuation adjacent to CJK characters to full-width equivalents,
	// leaving decimal numbers (3.4), URLs, and pure English phrases untouched.
	out = out
		.replace(/([\u4e00-\u9fff])\s*,\s*/g, "$1，")
		.replace(/,\s*([\u4e00-\u9fff])/g, "，$1")
		.replace(/([\u4e00-\u9fff])\s*\.(?!\d)\s*/g, "$1。")
		.replace(/([\u4e00-\u9fff])\s*\?\s*/g, "$1？")
		.replace(/([\u4e00-\u9fff])\s*!\s*/g, "$1！")
		.replace(/([\u4e00-\u9fff])\s*:\s*/g, "$1：")
		.replace(/([\u4e00-\u9fff])\s*;\s*/g, "$1；");

	// Collapse duplicate punctuation and strip stray spaces around CJK punctuation.
	out = out
		.replace(/([，。？！：；])\1+/g, "$1")
		.replace(/\s+([，。？！：；])/g, "$1")
		.replace(/^[，。？！：；]+/, "")
		.trim();
	return out;
}

/**
 * Wraps Chinese-dominant caption text by display width (CJK = 2, ASCII = 1),
 * preferring punctuation breaks and never splitting inside English words/numbers.
 */
export function wrapChineseCaptionLines(
	text: string,
	maxDisplayUnits = DEFAULT_ZH_MAX_DISPLAY_UNITS,
): string {
	const clean = text.replace(/\r?\n+/g, " ").trim();
	if (!clean) return "";
	const limit = Math.max(12, maxDisplayUnits);
	if (displayWidthOf(clean) <= limit) return clean;

	const tokens = clean.match(
		/[\u4e00-\u9fff][，。？！：；、]?|[A-Za-z0-9_.-]+[,.?!:;]?|\s+|./g,
	) ?? [clean];

	const lines: string[] = [];
	let current = "";
	let currentWidth = 0;

	for (const token of tokens) {
		const isSpace = /^\s+$/.test(token);
		if (isSpace && current === "") continue;
		const w = displayWidthOf(token);

		if (current !== "" && currentWidth + w > limit) {
			lines.push(current.trimEnd());
			current = isSpace ? "" : token;
			currentWidth = isSpace ? 0 : w;
		} else {
			current += token;
			currentWidth += w;
		}

		// Prefer natural line break right after strong CJK punctuation when past half-line.
		if (/[，。？！：；]$/.test(token) && currentWidth >= Math.floor(limit * 0.55)) {
			lines.push(current.trimEnd());
			current = "";
			currentWidth = 0;
		}
	}
	if (current.trim()) {
		lines.push(current.trim());
	}
	return lines.join("\n");
}

/**
 * Pure Chinese caption post-processor:
 * 1. Returns `text` unchanged when `enabled` is false/undefined.
 * 2. Applies project `vocabulary` hints.
 * 3. Only runs Chinese filler removal, punctuation normalization, and width wrapping
 *    when Chinese character ratio meets the dominance threshold.
 */
export function postProcessChineseCaptionText(
	text: string,
	options: ZhPostProcessOptions = {},
): string {
	if (!options.enabled) return text;
	if (!text || !text.trim()) return "";

	let out = applyVocabularyHints(text, options.vocabulary);
	if (!isChineseDominant(out)) {
		return out.trim();
	}
	out = stripChineseFillers(out, options.vocabulary);
	if (!out) return "";
	out = normalizeChinesePunctuation(out);
	if (!out) return "";
	return wrapChineseCaptionLines(out, options.maxDisplayUnits);
}

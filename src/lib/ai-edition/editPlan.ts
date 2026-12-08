import type { AiEditionToolCallSummary } from "../../native/contracts";
import { type AxcutDocument, ensureDocument } from "./schema";

export type EditPlanKind =
	| "clips"
	| "trim"
	| "zoom"
	| "speed"
	| "mute"
	| "caption"
	| "annotation"
	| "shader"
	| "audio"
	| "layout"
	| "appearance";

export type EditPlanAction = "added" | "removed" | "updated";

export interface EditPlanItem {
	kind: EditPlanKind;
	action: EditPlanAction;
	count: number;
	durationSec?: number;
	detail?: string;
}

export type EditPlanAuditSeverity = "pass" | "warn" | "error";

export type EditPlanAuditCode =
	| "schema-valid"
	| "revision-current"
	| "revision-stale"
	| "over-trim"
	| "dense-zoom"
	| "no-changes";

export interface EditPlanAuditFinding {
	id: string;
	severity: EditPlanAuditSeverity;
	code: EditPlanAuditCode;
	detail?: string;
}

export interface EditPlan {
	id: string;
	source: "chat" | "recipe";
	label: string;
	baseRevision: number | undefined;
	beforeDocument: AxcutDocument | undefined;
	proposedDocument: AxcutDocument;
	hasChanges: boolean;
	items: EditPlanItem[];
	toolCalls: AiEditionToolCallSummary[];
	audits: EditPlanAuditFinding[];
	createdAt: string;
}

export interface BuildEditPlanInput {
	id?: string;
	source?: "chat" | "recipe";
	label?: string;
	beforeDocument: AxcutDocument | undefined;
	proposedDocument: unknown;
	baseRevision?: number;
	toolCalls?: AiEditionToolCallSummary[];
	nowIso?: string;
}

function stableJson(value: unknown): string {
	if (value === null || typeof value !== "object") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map((v) => stableJson(v)).join(",")}]`;
	}
	const record = value as Record<string, unknown>;
	const keys = Object.keys(record).sort();
	return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(record[k])}`).join(",")}}`;
}

function diffByIdOrJson<T>(
	before: readonly T[],
	after: readonly T[],
	getId?: (item: T) => string,
): { added: T[]; removed: T[] } {
	if (getId) {
		const beforeMap = new Map(before.map((item) => [getId(item), item]));
		const afterMap = new Map(after.map((item) => [getId(item), item]));
		const added = after.filter((item) => !beforeMap.has(getId(item)));
		const removed = before.filter((item) => !afterMap.has(getId(item)));
		return { added, removed };
	}
	const beforeSet = new Set(before.map((item) => stableJson(item)));
	const afterSet = new Set(after.map((item) => stableJson(item)));
	const added = after.filter((item) => !beforeSet.has(stableJson(item)));
	const removed = before.filter((item) => !afterSet.has(stableJson(item)));
	return { added, removed };
}

function sumRangeSeconds(ranges: ReadonlyArray<{ startSec: number; endSec: number }>): number {
	return ranges.reduce((acc, r) => acc + Math.max(0, r.endSec - r.startSec), 0);
}

function sumMsSeconds(ranges: ReadonlyArray<{ startMs: number; endMs: number }>): number {
	return ranges.reduce((acc, r) => acc + Math.max(0, r.endMs - r.startMs) / 1000, 0);
}

function roundSec(value: number): number {
	return Math.round(value * 10) / 10;
}

function totalClipDurationSec(doc: AxcutDocument): number {
	return doc.timeline.clips.reduce(
		(acc, c) => acc + Math.max(0, c.timelineEndSec - c.timelineStartSec),
		0,
	);
}

function readLegacyRecord(doc: AxcutDocument | undefined): Record<string, unknown> {
	if (!doc?.legacyEditor || typeof doc.legacyEditor !== "object") return {};
	return doc.legacyEditor as Record<string, unknown>;
}

/**
 * Compile a structured, auditable Plan-Audit-Apply report comparing the baseline
 * document snapshot against the agent's (or recipe's) proposed document.
 */
export function buildEditPlan(input: BuildEditPlanInput): EditPlan {
	const proposed = ensureDocument(input.proposedDocument);
	const before = input.beforeDocument;
	const items: EditPlanItem[] = [];

	// 1. Clips
	const clipDiff = diffByIdOrJson(
		before?.timeline.clips ?? [],
		proposed.timeline.clips,
		(c) => c.id,
	);
	if (clipDiff.added.length > 0) {
		items.push({ kind: "clips", action: "added", count: clipDiff.added.length });
	}
	if (clipDiff.removed.length > 0) {
		items.push({ kind: "clips", action: "removed", count: clipDiff.removed.length });
	}

	// 2. Trim ranges
	const trimDiff = diffByIdOrJson(
		before?.timeline.trimRanges ?? [],
		proposed.timeline.trimRanges,
		(t) => t.id,
	);
	if (trimDiff.added.length > 0) {
		items.push({
			kind: "trim",
			action: "added",
			count: trimDiff.added.length,
			durationSec: roundSec(sumRangeSeconds(trimDiff.added)),
		});
	}
	if (trimDiff.removed.length > 0) {
		items.push({
			kind: "trim",
			action: "removed",
			count: trimDiff.removed.length,
			durationSec: roundSec(sumRangeSeconds(trimDiff.removed)),
		});
	}

	// 3. Zoom ranges
	const zoomDiff = diffByIdOrJson(before?.zoomRanges ?? [], proposed.zoomRanges, (z) => z.id);
	if (zoomDiff.added.length > 0) {
		items.push({
			kind: "zoom",
			action: "added",
			count: zoomDiff.added.length,
			durationSec: roundSec(sumMsSeconds(zoomDiff.added)),
		});
	}
	if (zoomDiff.removed.length > 0) {
		items.push({
			kind: "zoom",
			action: "removed",
			count: zoomDiff.removed.length,
		});
	}

	// 4. Speed ranges (timeline.speedRanges + legacyEditor.speedRegions)
	const speedDiff = diffByIdOrJson(
		before?.timeline.speedRanges ?? [],
		proposed.timeline.speedRanges,
	);
	if (speedDiff.added.length > 0) {
		items.push({
			kind: "speed",
			action: "added",
			count: speedDiff.added.length,
			durationSec: roundSec(sumRangeSeconds(speedDiff.added)),
		});
	}
	if (speedDiff.removed.length > 0) {
		items.push({ kind: "speed", action: "removed", count: speedDiff.removed.length });
	}

	// 5. Mute ranges
	const muteDiff = diffByIdOrJson(before?.timeline.muteRanges ?? [], proposed.timeline.muteRanges);
	if (muteDiff.added.length > 0) {
		items.push({
			kind: "mute",
			action: "added",
			count: muteDiff.added.length,
			durationSec: roundSec(sumRangeSeconds(muteDiff.added)),
		});
	}
	if (muteDiff.removed.length > 0) {
		items.push({ kind: "mute", action: "removed", count: muteDiff.removed.length });
	}

	// 6. Captions (ranges + captionSettings)
	const captionDiff = diffByIdOrJson(
		before?.timeline.captionRanges ?? [],
		proposed.timeline.captionRanges,
	);
	const beforeLegacy = readLegacyRecord(before);
	const afterLegacy = readLegacyRecord(proposed);
	const captionSettingsChanged =
		stableJson(beforeLegacy.captionSettings) !== stableJson(afterLegacy.captionSettings);
	if (captionDiff.added.length > 0) {
		items.push({ kind: "caption", action: "added", count: captionDiff.added.length });
	}
	if (captionDiff.removed.length > 0) {
		items.push({ kind: "caption", action: "removed", count: captionDiff.removed.length });
	}
	if (captionSettingsChanged) {
		items.push({ kind: "caption", action: "updated", count: 1, detail: "captionSettings" });
	}

	// 7. Annotations
	const annotationDiff = diffByIdOrJson(
		before?.annotations ?? [],
		proposed.annotations,
		(a) => a.id,
	);
	if (annotationDiff.added.length > 0) {
		items.push({ kind: "annotation", action: "added", count: annotationDiff.added.length });
	}
	if (annotationDiff.removed.length > 0) {
		items.push({ kind: "annotation", action: "removed", count: annotationDiff.removed.length });
	}

	// 8. Shader effects
	const shaderDiff = diffByIdOrJson(
		before?.shaderEffectRanges ?? [],
		proposed.shaderEffectRanges ?? [],
		(s) => s.id,
	);
	if (shaderDiff.added.length > 0) {
		items.push({ kind: "shader", action: "added", count: shaderDiff.added.length });
	}
	if (shaderDiff.removed.length > 0) {
		items.push({ kind: "shader", action: "removed", count: shaderDiff.removed.length });
	}

	// 9. Audio tracks
	const audioDiff = diffByIdOrJson(before?.audioTracks ?? [], proposed.audioTracks, (t) => t.id);
	if (audioDiff.added.length > 0) {
		items.push({ kind: "audio", action: "added", count: audioDiff.added.length });
	}
	if (audioDiff.removed.length > 0) {
		items.push({ kind: "audio", action: "removed", count: audioDiff.removed.length });
	}

	// 10. Layout regions & aspectRatio
	const beforeLayout = before?.layoutRegions ?? [];
	const afterLayout = proposed.layoutRegions ?? [];
	const layoutChanged = stableJson(beforeLayout) !== stableJson(afterLayout);
	const beforeAspect =
		typeof beforeLegacy.aspectRatio === "string" ? beforeLegacy.aspectRatio : undefined;
	const afterAspect =
		typeof afterLegacy.aspectRatio === "string" ? afterLegacy.aspectRatio : undefined;
	if (beforeAspect !== afterAspect && afterAspect) {
		items.push({
			kind: "layout",
			action: "updated",
			count: 1,
			detail: beforeAspect ? `${beforeAspect} → ${afterAspect}` : afterAspect,
		});
	} else if (layoutChanged) {
		items.push({
			kind: "layout",
			action: "updated",
			count: Math.max(1, afterLayout.length),
		});
	}

	// 11. Appearance / remaining legacyEditor keys
	const ignoredLegacyKeys = new Set(["aspectRatio", "captionSettings"]);
	const legacyKeys = new Set([...Object.keys(beforeLegacy), ...Object.keys(afterLegacy)]);
	const changedAppearanceKeys: string[] = [];
	for (const key of legacyKeys) {
		if (ignoredLegacyKeys.has(key)) continue;
		if (stableJson(beforeLegacy[key]) !== stableJson(afterLegacy[key])) {
			changedAppearanceKeys.push(key);
		}
	}
	if (changedAppearanceKeys.length > 0) {
		const previewKeys = changedAppearanceKeys.slice(0, 3).join(", ");
		items.push({
			kind: "appearance",
			action: "updated",
			count: changedAppearanceKeys.length,
			detail:
				changedAppearanceKeys.length > 3
					? `${previewKeys} +${changedAppearanceKeys.length - 3}`
					: previewKeys,
		});
	}

	// Title change fallback when nothing else changed
	const titleChanged = before !== undefined && before.project.title !== proposed.project.title;
	const hasChanges =
		items.length > 0 || titleChanged || stableJson(before) !== stableJson(proposed);

	// Automated Audit Findings
	const audits: EditPlanAuditFinding[] = [
		{ id: "audit-schema", severity: "pass", code: "schema-valid" },
	];

	if (!hasChanges) {
		audits.push({ id: "audit-no-changes", severity: "warn", code: "no-changes" });
	}

	const clipSec = totalClipDurationSec(proposed);
	if (clipSec > 0 && trimDiff.added.length > 0) {
		const totalTrimSec = sumRangeSeconds(proposed.timeline.trimRanges);
		const ratio = totalTrimSec / clipSec;
		if (ratio >= 0.75) {
			audits.push({
				id: "audit-over-trim",
				severity: "warn",
				code: "over-trim",
				detail: `${Math.round(ratio * 100)}%`,
			});
		}
	}

	if (clipSec >= 3 && proposed.zoomRanges.length > Math.ceil(clipSec / 3)) {
		audits.push({
			id: "audit-dense-zoom",
			severity: "warn",
			code: "dense-zoom",
			detail: `${proposed.zoomRanges.length} / ${roundSec(clipSec)}s`,
		});
	}

	return {
		id: input.id ?? `plan_${Date.now()}`,
		source: input.source ?? "chat",
		label: input.label ?? "",
		baseRevision: input.baseRevision,
		beforeDocument: before,
		proposedDocument: proposed,
		hasChanges,
		items,
		toolCalls: input.toolCalls ?? [],
		audits,
		createdAt: input.nowIso ?? new Date().toISOString(),
	};
}

/**
 * Combines static plan audits with a live revision check immediately before Apply.
 */
export function auditEditPlanAgainstLive(
	plan: EditPlan,
	liveRevision: number | undefined,
): EditPlanAuditFinding[] {
	const findings = [...plan.audits];
	if (
		plan.baseRevision !== undefined &&
		liveRevision !== undefined &&
		plan.baseRevision !== liveRevision
	) {
		findings.unshift({
			id: "audit-revision-stale",
			severity: "warn",
			code: "revision-stale",
			detail: `r${plan.baseRevision} → r${liveRevision}`,
		});
	} else {
		findings.push({
			id: "audit-revision-current",
			severity: "pass",
			code: "revision-current",
		});
	}
	return findings;
}

const KIND_LABELS_ZH: Record<EditPlanKind, string> = {
	clips: "片段",
	trim: "裁剪去冗余",
	zoom: "镜头缩放",
	speed: "变速区间",
	mute: "静音区间",
	caption: "字幕样式/区间",
	annotation: "画面标注",
	shader: "视觉特效",
	audio: "音轨",
	layout: "画幅与布局",
	appearance: "画框与质感",
};

const KIND_LABELS_EN: Record<EditPlanKind, string> = {
	clips: "clips",
	trim: "trims",
	zoom: "zoom ranges",
	speed: "speed ranges",
	mute: "mute ranges",
	caption: "captions",
	annotation: "annotations",
	shader: "shader effects",
	audio: "audio tracks",
	layout: "layout / aspect",
	appearance: "appearance",
};

export function formatEditPlanItem(item: EditPlanItem, isZh: boolean): string {
	const label = isZh ? KIND_LABELS_ZH[item.kind] : KIND_LABELS_EN[item.kind];
	const durationPart =
		item.durationSec !== undefined && item.durationSec > 0
			? isZh
				? `（${item.durationSec}s）`
				: ` (${item.durationSec}s)`
			: "";
	const detailPart = item.detail ? ` · ${item.detail}` : "";
	if (isZh) {
		const verb = item.action === "added" ? "新增" : item.action === "removed" ? "移除" : "调整";
		const countText = item.action === "updated" && item.detail ? "" : ` ${item.count} 项`;
		return `${verb}「${label}」${countText}${durationPart}${detailPart}`;
	}
	const verb = item.action === "added" ? "Add" : item.action === "removed" ? "Remove" : "Update";
	const countText = item.action === "updated" && item.detail ? "" : ` ${item.count}`;
	return `${verb}${countText} ${label}${durationPart}${detailPart}`;
}

export function formatEditPlanAudit(finding: EditPlanAuditFinding, isZh: boolean): string {
	const suffix = finding.detail ? `（${finding.detail}）` : "";
	switch (finding.code) {
		case "schema-valid":
			return isZh ? "工程 Schema 结构校验通过" : "Document schema validation passed";
		case "revision-current":
			return isZh ? "工程版本未冲突，可安全原子写入" : "Project revision matches snapshot";
		case "revision-stale":
			return isZh
				? `工程在预览期间有手动修改${suffix}，应用前请确认`
				: `Project changed during review${suffix}`;
		case "over-trim":
			return isZh
				? `裁剪比例较高${suffix}，请留意是否误删有效内容`
				: `High trim ratio${suffix}; verify kept footage`;
		case "dense-zoom":
			return isZh
				? `缩放关键帧较密集${suffix}，可能产生频繁推拉`
				: `Frequent zoom keyframes${suffix}`;
		case "no-changes":
			return isZh ? "未检测到时间轴或外观实质变更" : "No substantive edits detected";
	}
}

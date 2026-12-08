import { describe, expect, it } from "vitest";
import {
	auditEditPlanAgainstLive,
	buildEditPlan,
	formatEditPlanAudit,
	formatEditPlanItem,
} from "./editPlan";
import { createEmptyDocument } from "./schema";

describe("editPlan", () => {
	it("summarizes trims, zooms, aspect ratio, and appearance changes", () => {
		const before = createEmptyDocument({
			projectId: "proj-1",
			title: "Demo",
			createdAt: "2026-12-08T12:00:00.000Z",
		});
		before.timeline.clips.push({
			id: "clip-1",
			assetId: "asset-1",
			sourceStartSec: 0,
			sourceEndSec: 30,
			timelineStartSec: 0,
			timelineEndSec: 30,
			wordRefs: [],
			origin: "system",
			reason: "",
		});

		const proposed = structuredClone(before);
		proposed.timeline.trimRanges.push({
			id: "trim-1",
			assetId: "asset-1",
			clipId: "clip-1",
			startSec: 2,
			endSec: 6.5,
			reason: "silence",
			origin: "agent",
		});
		proposed.zoomRanges.push({
			id: "zoom-1",
			clipId: "clip-1",
			sourceStartSec: 8,
			sourceEndSec: 12,
			startMs: 8000,
			endMs: 12000,
			depth: 2,
			focus: { cx: 0.5, cy: 0.5 },
			focusMode: "auto",
		});
		proposed.legacyEditor = { aspectRatio: "9:16", padding: 36 };

		const plan = buildEditPlan({
			source: "chat",
			label: "帮我剪掉气口并适配竖屏",
			beforeDocument: before,
			proposedDocument: proposed,
			baseRevision: 5,
		});

		expect(plan.hasChanges).toBe(true);
		expect(plan.baseRevision).toBe(5);
		expect(plan.items).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ kind: "trim", action: "added", count: 1, durationSec: 4.5 }),
				expect.objectContaining({ kind: "zoom", action: "added", count: 1, durationSec: 4 }),
				expect.objectContaining({ kind: "layout", action: "updated", detail: "9:16" }),
				expect.objectContaining({ kind: "appearance", action: "updated", detail: "padding" }),
			]),
		);
		expect(formatEditPlanItem(plan.items[0], true)).toContain("裁剪去冗余");
	});

	it("flags over-trimming, dense zooms, and stale live revisions in audit findings", () => {
		const before = createEmptyDocument({
			projectId: "proj-2",
			title: "Demo",
			createdAt: "2026-12-08T12:00:00.000Z",
		});
		before.timeline.clips.push({
			id: "clip-1",
			assetId: "asset-1",
			sourceStartSec: 0,
			sourceEndSec: 10,
			timelineStartSec: 0,
			timelineEndSec: 10,
			wordRefs: [],
			origin: "system",
			reason: "",
		});

		const proposed = structuredClone(before);
		proposed.timeline.trimRanges.push({
			id: "trim-heavy",
			assetId: "asset-1",
			clipId: "clip-1",
			startSec: 1,
			endSec: 9,
			reason: "cut",
			origin: "agent",
		});
		for (let i = 0; i < 5; i++) {
			proposed.zoomRanges.push({
				id: `z-${i}`,
				clipId: "clip-1",
				sourceStartSec: i,
				sourceEndSec: i + 1,
				startMs: i * 1000,
				endMs: (i + 1) * 1000,
				depth: 2,
				focus: { cx: 0.5, cy: 0.5 },
			});
		}

		const plan = buildEditPlan({
			beforeDocument: before,
			proposedDocument: proposed,
			baseRevision: 3,
		});

		const liveAudits = auditEditPlanAgainstLive(plan, 7);
		const codes = liveAudits.map((a) => a.code);
		expect(codes).toContain("schema-valid");
		expect(codes).toContain("over-trim");
		expect(codes).toContain("dense-zoom");
		expect(codes).toContain("revision-stale");
		expect(formatEditPlanAudit(liveAudits[0], true)).toContain("r3 → r7");
	});

	it("reports no-changes when document is unchanged", () => {
		const doc = createEmptyDocument({
			projectId: "proj-3",
			title: "Unchanged",
			createdAt: "2026-12-08T12:00:00.000Z",
		});
		const plan = buildEditPlan({
			beforeDocument: doc,
			proposedDocument: doc,
			baseRevision: 1,
		});
		expect(plan.hasChanges).toBe(false);
		expect(plan.audits.some((a) => a.code === "no-changes")).toBe(true);
	});
});

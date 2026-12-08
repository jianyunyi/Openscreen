// The project's own fields and its media, as MCP tools: rename the project, import a
// file into its media, remove one. Run by the tool runner like any document edit
// (openscreen-mcp-server.ts), so the project open in the editor changes there, live
// and one Ctrl/Cmd+Z step, and any other project meets the same checkpoint rule. The
// app's channel serves them too, so `openscreen mcp` hands them to the running app.
//
// Deleting a project is deliberately not here: it cannot be undone, and nothing an
// agent makes needs it.

import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { createId } from "../../src/lib/ai-edition/document/ids";
import {
	buildEditPlan,
	formatEditPlanAudit,
	formatEditPlanItem,
} from "../../src/lib/ai-edition/editPlan";
import { applyCreatorRecipe } from "../../src/lib/ai-edition/recipes/creatorRecipes";
import type { AxcutAsset, AxcutDocument } from "../../src/lib/ai-edition/schema";
import type { AutoZoomSuggestion } from "../../src/lib/ai-edition/timeline/zoom-suggestions";
import type { AgentToolExecution } from "../ai-edition/agent-tools";
import {
	assetKindForPath,
	documentWithAsset,
	documentWithoutAsset,
	unsupportedAssetPath,
} from "../ai-edition/document-service";
import type { OpenedVideo } from "./hidden-video";

export const SET_PROJECT_INFO_TOOL = "setProjectInfo";
export const IMPORT_MEDIA_TOOL = "importMedia";
export const REMOVE_MEDIA_TOOL = "removeMedia";
export const APPLY_CREATOR_RECIPE_TOOL = "applyCreatorRecipe";

/** The runner's edits to a project that are not the document executor's. */
export const PROJECT_EDIT_TOOLS: ReadonlySet<string> = new Set([
	SET_PROJECT_INFO_TOOL,
	IMPORT_MEDIA_TOOL,
	REMOVE_MEDIA_TOOL,
	APPLY_CREATOR_RECIPE_TOOL,
]);

const setProjectInfoArgs = z.object({
	title: z.string().describe("The project's new name."),
});

const importMediaArgs = z.object({
	path: z
		.string()
		.describe(
			"Absolute path of the file. Video: .mp4, .mov, .m4v, .webm, .mkv, .avi, .wmv. Audio: .mp3, .wav, .m4a, .aac, .flac, .ogg, .oga, .opus, .webm.",
		),
	kind: z
		.enum(["video", "audio"])
		.optional()
		.describe(
			"What the file is. Default: audio for an audio-only extension, video otherwise, so pass audio for a .webm that holds only sound.",
		),
	label: z.string().optional().describe("Its name in the project's media. Default: the file name."),
});

const removeMediaArgs = z.object({
	assetId: z.string().describe("The asset to remove, from getCurrentDocument's assets."),
});

const applyCreatorRecipeArgs = z.object({
	recipeId: z
		.enum([
			"xiaohongshu-9-16",
			"xiaohongshu-3-4",
			"douyin-9-16-3d",
			"bilibili-16-9",
			"product-launch-3d",
		])
		.describe(
			"Creator recipe preset to apply: xiaohongshu-9-16, xiaohongshu-3-4, douyin-9-16-3d, bilibili-16-9, or product-launch-3d.",
		),
	bannerTitle: z
		.string()
		.optional()
		.describe("Optional top hook banner text for vertical recipes."),
});

export const PROJECT_TOOLS = [
	{
		name: SET_PROJECT_INFO_TOOL,
		description:
			"Rename the project: its title in ZhiQue's project list and in the editor's top bar, as renaming it there does. Changes nothing else.",
		inputSchema: setProjectInfoArgs,
		destructive: false,
	},
	{
		name: IMPORT_MEDIA_TOOL,
		description:
			"Add a video or audio file from disk to the project's media, as the editor's Import does. It does not place it on the timeline. An audio file is then played by a track you lay with addAudio. A video becomes the project's footage when it has none yet (a project createProject made without a video): replaceTimeline then lays it out. Returns the new assetId and the file's durationSec, null when ZhiQue could not read it (the editor reads it again when it opens the project).",
		inputSchema: importMediaArgs,
		destructive: false,
	},
	{
		name: REMOVE_MEDIA_TOOL,
		description:
			"Remove a file from the project's media. Refused while the timeline still uses it: remove its clips (removeClip) and its audio tracks (removeModifier) first. The file on disk is left alone.",
		inputSchema: removeMediaArgs,
		destructive: true,
	},
	{
		name: APPLY_CREATOR_RECIPE_TOOL,
		description:
			"Apply a high-craft creator recipe in one step (aspect ratio, padding/frame polish, silence trims, cursor auto-zooms, and optional hook banner), returning an auditable summary of applied edits.",
		inputSchema: applyCreatorRecipeArgs,
		destructive: false,
	},
] as const;

function failure(message: string): AgentToolExecution {
	return { ok: false, resultJson: JSON.stringify({ error: message }) };
}

/** Why `filePath` cannot be imported as `kind`, or `null` when it can. */
export async function mediaPathProblem(
	filePath: string,
	kind: "video" | "audio",
): Promise<string | null> {
	if (!path.isAbsolute(filePath)) return `The path must be absolute, got "${filePath}".`;
	const unsupported = unsupportedAssetPath({ path: filePath, kind });
	if (unsupported) return unsupported;
	const stat = await fs.stat(filePath).catch(() => null);
	if (!stat?.isFile()) return `No file at "${filePath}".`;
	return null;
}

export function setProjectInfo(document: AxcutDocument, rawArgs: unknown): AgentToolExecution {
	const parsed = setProjectInfoArgs.safeParse(rawArgs);
	if (!parsed.success) return failure(parsed.error.message);
	// Trimmed and never empty, as the editor's name field commits it.
	const title = parsed.data.title.trim();
	if (!title) return failure("title must not be empty.");
	return {
		ok: true,
		resultJson: JSON.stringify({ ok: true, title }),
		document: { ...document, project: { ...document.project, title } },
	};
}

export function applyCreatorRecipeTool(
	document: AxcutDocument,
	rawArgs: unknown,
	autoZoomSuggestions: AutoZoomSuggestion[] = [],
): AgentToolExecution {
	const parsed = applyCreatorRecipeArgs.safeParse(rawArgs);
	if (!parsed.success) return failure(parsed.error.message);
	if (document.timeline.clips.length === 0) {
		return failure("The timeline has no clips yet. Record or import a video first.");
	}
	const recipeResult = applyCreatorRecipe(document, parsed.data.recipeId, {
		autoZoomSuggestions,
		bannerTitle: parsed.data.bannerTitle,
	});
	const plan = buildEditPlan({
		source: "recipe",
		label: parsed.data.recipeId,
		beforeDocument: document,
		proposedDocument: recipeResult.document,
	});
	return {
		ok: true,
		resultJson: JSON.stringify({
			ok: true,
			recipeId: parsed.data.recipeId,
			aspectRatio: recipeResult.aspectRatio,
			addedSilenceTrims: recipeResult.addedSilenceTrims,
			addedAutoZooms: recipeResult.addedAutoZooms,
			addedTitleAnnotation: recipeResult.addedTitleAnnotation,
			plannedEdits: plan.items.map((item) => formatEditPlanItem(item, false)),
			audits: plan.audits.map((finding) => ({
				severity: finding.severity,
				code: finding.code,
				message: formatEditPlanAudit(finding, false),
			})),
		}),
		document: recipeResult.document,
	};
}

export function removeMedia(document: AxcutDocument, rawArgs: unknown): AgentToolExecution {
	const parsed = removeMediaArgs.safeParse(rawArgs);
	if (!parsed.success) return failure(parsed.error.message);
	const { assetId } = parsed.data;
	if (!document.assets.some((asset) => asset.id === assetId)) {
		return failure(`Unknown asset: ${assetId}. getCurrentDocument lists the project's assets.`);
	}
	const clips = document.timeline.clips.filter((clip) => clip.assetId === assetId);
	const tracks = document.audioTracks.filter((track) => track.assetId === assetId);
	if (clips.length > 0 || tracks.length > 0) {
		const uses = [
			...(clips.length ? [`clips ${clips.map((clip) => clip.id).join(", ")} (removeClip)`] : []),
			...(tracks.length
				? [`audio tracks ${tracks.map((track) => track.id).join(", ")} (removeModifier)`]
				: []),
		];
		return failure(
			`Asset ${assetId} is still on the timeline, so nothing was removed. Remove its ${uses.join(" and its ")} first.`,
		);
	}
	const next = documentWithoutAsset(document, assetId);
	return {
		ok: true,
		resultJson: JSON.stringify({
			ok: true,
			removed: assetId,
			primaryAssetId: next.project.primaryAssetId ?? null,
		}),
		document: next,
	};
}

export interface ImportMediaDeps {
	/** The duration probe the editor's footage goes through (hidden-video.ts). */
	openVideo?(filePath: string): Promise<OpenedVideo>;
	/** Lets the editor read the file, as picking it in the editor would. */
	approveMedia?(filePath: string): void;
}

/**
 * Checks and measures the file, then returns the edit that files it: computed before the
 * runner reads the project, so the slow probe never holds a snapshot open. A string is
 * why it cannot be imported.
 */
export async function prepareImportMedia(
	rawArgs: unknown,
	deps: ImportMediaDeps,
): Promise<((document: AxcutDocument) => Promise<AgentToolExecution>) | string> {
	const parsed = importMediaArgs.safeParse(rawArgs);
	if (!parsed.success) return JSON.stringify({ error: parsed.error.message });
	const { path: filePath, label } = parsed.data;
	const kind = parsed.data.kind ?? assetKindForPath(filePath);
	const problem = await mediaPathProblem(filePath, kind);
	if (problem) return JSON.stringify({ error: problem });

	const sizeBytes = (await fs.stat(filePath)).size;
	// Not fatal, as in the editor: a file Chromium cannot decode may still be one the
	// compositor plays, and the editor probes it again once it opens the project.
	const probed = await deps.openVideo?.(filePath).then(
		(video) => {
			video.close();
			return video;
		},
		() => null,
	);
	const durationSec =
		probed && Number.isFinite(probed.durationSec) && probed.durationSec > 0
			? probed.durationSec
			: undefined;
	deps.approveMedia?.(filePath);

	return async (document) => {
		const asset: AxcutAsset = {
			id: createId("asset"),
			kind,
			label: label?.trim() || path.basename(filePath),
			originalPath: filePath,
			sizeBytes,
			cameraTrack: null,
			...(durationSec ? { durationSec } : {}),
			...(kind === "video" && probed && probed.width > 0
				? { video: { codec: "unknown", width: probed.width, height: probed.height, fps: 0 } }
				: {}),
		};
		const next = documentWithAsset(document, asset);
		return {
			ok: true,
			resultJson: JSON.stringify({
				ok: true,
				assetId: asset.id,
				kind,
				label: asset.label,
				durationSec: durationSec ?? null,
				primaryAssetId: next.project.primaryAssetId ?? null,
			}),
			document: next,
		};
	};
}

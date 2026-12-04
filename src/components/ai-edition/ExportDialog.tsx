// Export dialog for the new editor. Wires together:
// 1. pickExportSavePath (native save dialog)
// 2. the native D3D exporter (exportMultiNative / exportGifNative)
// 3. per-job cancellation (MP4 and GIF), with native cleanup before returning to options
//
// Format/quality/GIF options live in the dialog's local state. The
// dialog uses the new shell's modal style.

import { Crown, Download, FileVideo, FolderOpen, Loader2, Lock, Star } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useScopedT } from "@/contexts/I18nContext";
import { prepareClickSound } from "@/lib/ai-edition/clickSound";
import {
	collectEffectiveClipDims,
	type Dims,
	pickExtremeDims,
	referenceClipDims,
	resolveAspectRatioValue,
} from "@/lib/ai-edition/document/outputFormat";
import type { AxcutDocument } from "@/lib/ai-edition/schema";
import { getEditorSettings } from "@/lib/ai-edition/store/editorSettings";
import { assetCameraSource } from "@/lib/ai-edition/timeline/camera";
import { resolveClipSourceEndSec } from "@/lib/ai-edition/timeline/clipDuration";
import { brandNameFor, isZhNow, pick, useIsZh } from "@/lib/commercial/brandCopy";
import {
	BRAND_WATERMARK_TEXT,
	isFreeTierRestricted,
	useCommercialStore,
	withCommercialWatermark,
} from "@/lib/commercial/license";
import {
	isDurationOverPlatformLimit,
	PLATFORM_PRESETS,
	type PlatformId,
	type PlatformPreset,
} from "@/lib/export/platformPresets";
import {
	type ExportFormat,
	type ExportProgress,
	type ExportQuality,
	GIF_FRAME_RATES,
	GIF_SIZE_PRESETS,
	type GifFrameRate,
	type GifSizePreset,
	MP4_FRAME_RATES,
	type Mp4FrameRate,
} from "@/lib/exporter";
import { calculateMp4ExportSettings, wouldUpscale } from "@/lib/exporter/mp4ExportSettings";
import { outputFrameCount } from "@/lib/exporter/outputFrameCount";
import {
	cancelExportNative,
	exportGifNative,
	exportMultiNative,
	useIsCpuCompositor,
} from "@/native";
import { NativeBridgeRequestError } from "@/native/client";
import type { CompositorClipInput } from "@/native/contracts";
import { buildSceneDescription, resolveVisibleClips } from "@/native/sceneDescription";
import type { AspectRatio } from "@/utils/aspectRatioUtils";
import { exportErrorMessage } from "./exportError";
import { ModalShell } from "./Modals";
import styles from "./NewEditorShell.module.css";
import { Toggle } from "./RightPanes";

type Phase = "idle" | "configuring" | "rendering" | "writing" | "done" | "error";

interface ActiveExport {
	id: string;
	cancelRequested: boolean;
	unsubscribe?: () => void;
}

function disposeExport(exportJob: ActiveExport | null) {
	exportJob?.unsubscribe?.();
	if (exportJob?.id) {
		void cancelExportNative(exportJob.id).catch((error) => {
			console.warn("[export] failed to cancel detached export", error);
		});
	}
}

/** hh:mm:ss (always shows hours, unlike the shared mm:ss `formatTimePadded`) — exports can run
 *  past an hour on either axis (video duration or render wall-time). */
function formatHms(totalSeconds: number): string {
	const s = Math.max(0, Math.round(totalSeconds));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const sec = s % 60;
	return [h, m, sec].map((v) => v.toString().padStart(2, "0")).join(":");
}

/** Opens the exported file's containing folder, selecting the file itself where the OS supports
 *  it. The main handler owns the fallback (`shell.openPath` on the parent directory) for the
 *  cases `showItemInFolder` rejects — a file moved or deleted since the export, or a platform
 *  that cannot reveal — so nothing here has to pre-check that the file still exists.
 *
 *  Shared by the success toast's action and the done panel's button so the two can't drift.
 *  `revealInFolder` is a bare ipcRenderer.invoke, so it rejects when the main handler throws,
 *  and resolves `{ success: false }` when even the fallback failed. The export already
 *  succeeded — failing to open the folder is not worth a second error toast, but it is worth
 *  a line. */
/** The URL itself lives in electron/star-prompt.ts and is never sent from here: main opens the
 *  repo root for every surface that offers a star, so the app menu and this prompt cannot drift
 *  to different links — and a Store copy cannot be walked towards Releases or an .exe. */
function openRepoPage(): void {
	void window.electronAPI
		?.openRepoPage?.()
		.catch((err) => console.warn("[export] could not open the repo page:", err));
}

function revealExportedFile(filePath: string): void {
	void window.electronAPI
		?.revealInFolder?.(filePath)
		.then((result) => {
			if (!result?.success) {
				console.warn("[export] could not open the exported file's folder:", result?.error);
			}
		})
		.catch((err) => {
			console.warn("[export] failed to reveal the file in its folder:", err);
		});
}

/** Maps the document's timeline to the native multiclip export contract: ordered,
 *  trim-narrowed clips (`resolveVisibleClips` — shared with `buildSceneDescription` and
 *  `NativeCompositorOverlay`, so export/preview/scene all see the exact same clip stream),
 *  each with its asset's screen file + camera file (falls back to the screen when a clip has
 *  no camera — the no-webcam layout is a later step) and its source trim. */
function buildNativeClipList(document: AxcutDocument): CompositorClipInput[] {
	const assetById = new Map(document.assets.map((a) => [a.id, a]));
	return resolveVisibleClips(document).flatMap((clip) => {
		const asset = assetById.get(clip.assetId);
		if (!asset?.originalPath) {
			return [];
		}
		const camera = assetCameraSource(asset);
		// sourceEndSec is optional in the schema (unknown until probed) — fall back through
		// the single canonical precedence used by every consumer (clip.probe → asset.duration
		// → timeline-length guess). See `resolveClipSourceEndSec` for the full order.
		const sourceEndSec = resolveClipSourceEndSec(clip, asset);
		// ponytail: `hasAudio` stays optimistic for the same reason as in
		// `buildSceneDescription` — nothing populates `asset.audio` yet, and the
		// native side degrades cleanly on a stream-less file.
		return [
			{
				screenPath: asset.originalPath,
				webcamPath: camera.path,
				sourceStartSec: clip.sourceStartSec,
				sourceEndSec,
				webcamOffsetSec: camera.offsetSec,
				hasAudio: true,
			},
		];
	});
}

const QUALITY_OPTIONS: Array<{
	value: ExportQuality;
	labelKey: string;
}> = [
	{ value: "medium", labelKey: "exportQuality.low" },
	{ value: "good", labelKey: "exportQuality.medium" },
	{ value: "source", labelKey: "exportQuality.high" },
];

interface ExportDialogProps {
	open: boolean;
	onClose: () => void;
	document: AxcutDocument | null;
	initialQuality?: ExportQuality;
	onSetAspectRatio?: (aspectRatio: AspectRatio) => void;
}

export function ExportDialog({
	open,
	onClose,
	document,
	initialQuality,
	onSetAspectRatio,
}: ExportDialogProps) {
	const t = useScopedT("editor");
	const ts = useScopedT("settings");
	// No usable GPU: the export still applies every effect (output is identical), it
	// just runs on the software encoder and takes minutes instead of seconds.
	const cpuCompositor = useIsCpuCompositor();
	const isZh = useIsZh();
	const isPro = useCommercialStore((s) => s.isPro);
	const isFreeRestricted = isFreeTierRestricted(isPro);
	const [format, setFormat] = useState<ExportFormat>("mp4");
	const [quality, setQuality] = useState<ExportQuality>(() =>
		isFreeRestricted ? "medium" : (initialQuality ?? "good"),
	);
	useEffect(() => {
		setQuality((prev) => {
			if (isFreeRestricted) return "medium";
			return initialQuality ?? (prev === "medium" ? "good" : prev);
		});
	}, [isFreeRestricted, initialQuality]);
	const effectiveQuality: ExportQuality = isFreeRestricted ? "medium" : quality;
	const [fps, setFps] = useState<Mp4FrameRate>(60);
	const [gifFrameRate, setGifFrameRate] = useState<GifFrameRate>(15);
	const [gifSize, setGifSize] = useState<GifSizePreset>("medium");
	const [gifLoop, setGifLoop] = useState(true);
	const [phase, setPhase] = useState<Phase>("idle");
	const [progress, setProgress] = useState<ExportProgress | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [savedPath, setSavedPath] = useState<string | null>(null);
	// Null until the main process says this export is the one that earns the ask, and null again
	// the moment the user answers. The renderer never sees the counters behind that decision.
	const [starPrompt, setStarPrompt] = useState<{ store: boolean } | null>(null);
	const activeExport = useRef<ActiveExport | null>(null);
	const [cancelPending, setCancelPending] = useState(false);
	const [selectedPlatform, setSelectedPlatform] = useState<PlatformId | null>(null);
	const pickerGeneration = useRef(0);

	useEffect(
		() => () => {
			pickerGeneration.current += 1;
			disposeExport(activeExport.current);
			activeExport.current = null;
		},
		[],
	);

	// (Old behavior: the native compositor overlay used to be a top-level OS window outside the
	//  Chromium surface, so we'd hide it here to put this modal in front. The compositor now
	//  streams into a normal `<canvas>` inside the DOM — CSS z-index handles stacking naturally
	//  and there's no OS window to hide. The hide/show dance is now dead code; removed.)

	// Source dimensions come straight off `asset.video`. This dialog used to probe missing ones
	// into local state as a fallback for recordings that were never probed; `useTimeline` now
	// backfills them on editor load (before this dialog can open) and persists them, so every
	// consumer reads the one populated source instead of each re-probing on its own.
	const primaryAsset = useMemo(
		() =>
			document
				? (document.assets.find((a) => a.id === document.project.primaryAssetId) ??
					document.assets[0])
				: null,
		[document],
	);

	// Per-clip EFFECTIVE (post-crop) dims — single source of truth for both the "largest"
	// and "smallest" picks below, computed once instead of two near-identical hand-rolled
	// reduce+fallback loops. Crop is per-clip, so this must iterate clips, not assets: the
	// same recording can be cropped differently in two different clips on the timeline.
	const effectiveClipDims = useMemo<Dims[]>(
		() => (document ? collectEffectiveClipDims(document) : []),
		[document],
	);
	// (The "largest clip" pick lived here for the old renderer-side GIF path, which
	// sized to the best available footage independently of the quality tier. GIF now
	// goes through the same native exporter as MP4 and starts from its "Source" size, so
	// only the smallest-clip pick below is still needed.)

	// Smallest clip's true (cropped) footprint on the timeline — a multiclip timeline can mix
	// crops/resolutions, so this is what "Source" quality actually targets: sizing to the
	// SMALLEST clip's own resolution means no clip on the timeline is ever upscaled past its
	// true footprint by picking Source. It also feeds the upscale badge on the fixed
	// 720p/1080p tiers, which can still genuinely upscale a small clip.
	// Never null while there is a document: with no probed dims, `referenceClipDims` is the same
	// fallback the scene's output frame is built from. A null here used to send no size at all,
	// and the native side then encoded its own 1920x1080, a 16:9 file for a 9:16 preview.
	const smallestSource = useMemo(
		() =>
			pickExtremeDims(effectiveClipDims, "smallest") ??
			(document ? referenceClipDims(document) : null),
		[effectiveClipDims, document],
	);

	// Aspect the export normalizes to: the timeline's selected ratio (mirrors documentExporter),
	// so the sizes shown match what the export produces. Read through `getEditorSettings` — the
	// same typed façade the ratio dropdown writes through and `buildSceneDescription` reads — so
	// this dialog can't drift from the compositor if the storage ever moves. `resolveAspectRatioValue`
	// owns the legacy "native" case (uncropped reference asset), previously hand-rolled here.
	const EXPORT_ASPECT = useMemo(
		() => resolveAspectRatioValue(document, getEditorSettings(document).aspectRatio),
		[document],
	);
	// Output dimensions the export will produce for a given tier, from the (crop-aware)
	// SMALLEST clip on the timeline — see `smallestSource` above for why. Only "Source"
	// quality actually uses these as its target size; 720p/1080p target a fixed short side
	// regardless (`calculateDimensionsForShortSide`), so this only changes what "Source"
	// resolves to.
	const tierOutputDims = (value: ExportQuality) =>
		smallestSource
			? calculateMp4ExportSettings({
					quality: value,
					sourceWidth: smallestSource.width,
					sourceHeight: smallestSource.height,
					aspectRatioValue: EXPORT_ASPECT,
					frameRate: fps,
				})
			: null;

	// GIF is 8-bit indexed and grows fast with area, so the size preset caps the output
	// height. It starts from the "Source" size, never from the quality tier: that control is
	// MP4-only and hidden while GIF is picked, yet the tier an MP4 choice left behind used to
	// size the GIF (a 640x360 clip gave 852x480 after the 1080p tier, 640x360 after Source).
	// So no preset upscales and `original` is the source size. The native side falls back
	// to its own defaults when undefined.
	const gifOutputDims = (preset: GifSizePreset): { width?: number; height?: number } => {
		const source = tierOutputDims("source");
		if (!source) return {};
		const maxHeight = GIF_SIZE_PRESETS[preset].maxHeight;
		if (source.height <= maxHeight) {
			return { width: source.width, height: source.height };
		}
		const scale = maxHeight / source.height;
		// Even dimensions: the compositor rasterises to this size and the readback
		// assumes a tightly-packed RGBA buffer.
		const even = (n: number) => Math.max(2, Math.round(n * scale) & ~1);
		return { width: even(source.width), height: even(source.height) };
	};

	useEffect(() => {
		if (!open) {
			pickerGeneration.current += 1;
			disposeExport(activeExport.current);
			activeExport.current = null;
			setPhase("idle");
			setProgress(null);
			setError(null);
			setSavedPath(null);
			setCancelPending(false);
			// This component stays mounted across `open`, so an unanswered prompt would otherwise
			// survive the close and reappear on a later export's done panel — a second ask, which
			// is the one thing the whole feature is built to avoid.
			setStarPrompt(null);
		}
	}, [open]);

	const handleClose = () => {
		if (phase === "rendering" || phase === "writing" || phase === "configuring") return;
		onClose();
	};

	const handleCancel = async () => {
		const job = activeExport.current;
		if (phase !== "rendering" || !job?.id) {
			handleClose();
			return;
		}
		if (job.cancelRequested) return;
		job.cancelRequested = true;
		setCancelPending(true);
		try {
			const { accepted } = await cancelExportNative(job.id);
			// Native settlement decides the winner and confirms file cleanup. A refusal means the
			// export finishes on its own (already publishing, or an addon too old to cancel an
			// MP4), so the dialog goes back to showing its progress.
			if (!accepted && activeExport.current === job) {
				job.cancelRequested = false;
				setCancelPending(false);
			}
		} catch (err) {
			if (activeExport.current !== job) return;
			job.cancelRequested = false;
			setCancelPending(false);
			const message = err instanceof Error ? err.message : String(err);
			setError(message);
			setPhase("error");
			toast.error(message);
		}
	};

	const handleStart = async () => {
		if (!document || activeExport.current || phase === "configuring") return;
		const generation = ++pickerGeneration.current;
		const asset = primaryAsset;
		if (!asset) {
			setError(t("exportDialog.addVideoBeforeExporting"));
			setPhase("error");
			return;
		}

		const safeName = (document.project.title || "ZhiQue")
			.replace(/[^a-z0-9-_]+/gi, "_")
			.replace(/^_+|_+$/g, "")
			.slice(0, 60);
		const suggested = `${safeName || "export"}${format === "gif" ? ".gif" : ".mp4"}`;

		setPhase("configuring");
		setError(null);
		setProgress(null);
		setSavedPath(null);
		setCancelPending(false);
		setStarPrompt(null);

		let pickedPath: string | undefined;
		try {
			const picker = await window.electronAPI?.pickExportSavePath?.(suggested);
			pickedPath = picker && "path" in picker ? picker.path : undefined;
		} catch (err) {
			if (generation !== pickerGeneration.current) return;
			setError(err instanceof Error ? err.message : String(err));
			setPhase("error");
			return;
		}
		if (generation !== pickerGeneration.current) return;
		if (!pickedPath) {
			setPhase("idle");
			return;
		}

		// Both formats go through the native D3D exporter — same clips, same scene,
		// same frame walk in the compositor crate; only the container differs. There
		// is no CPU/web fallback: that path silently regressed to an ultra-slow CPU
		// render once, which is exactly the failure mode a flag-gated fallback
		// invites. Background/layout/webcam/cursor/effects come from the same scene
		// as the live preview, so an export can no longer disagree with what the
		// user previewed.
		//
		// The click sound's hits are read out of the take's sidecar into a cache the scene build
		// reads synchronously, so the read happens here — before anything is composed. Clicks
		// that will not load must not cost the user their export.
		await prepareClickSound(document).catch(() => undefined);
		// A close during that read has already run the cleanup, which had no job to cancel yet.
		if (generation !== pickerGeneration.current) return;
		{
			const job: ActiveExport = { id: crypto.randomUUID(), cancelRequested: false };
			activeExport.current = job;
			setPhase("rendering");
			// Render the real timeline when there are clips; else fall back to the fixture.
			const clips = buildNativeClipList(document);
			// GIF runs at its own frame rate, so the progress total has to use it.
			const outFps = format === "gif" ? gifFrameRate : fps;
			// Total frames the encoder will produce, known upfront from the timeline — the
			// native side only reports frames AFTER composing one (onNativeExportProgress),
			// it doesn't know or send a total, so this is computed here to turn that raw
			// count into a percentage.
			//
			// It has to count SPEED-ADJUSTED frames, not source seconds: a clip under a 1.25x
			// region emits 80% of `duration * fps`, which is where the "frozen at ~80%" of
			// OpenScreen#371 (upstream) came from — the bar climbed to 80% and the export finished
			// there. `outputFrameCount` mirrors the compositor's own span arithmetic.
			const sceneDesc = buildSceneDescription(document);
			const totalFrames = outputFrameCount(clips, sceneDesc.speedRegions, outFps);
			const startedAt = Date.now();
			const unsubscribeProgress = window.electronAPI?.onNativeExportProgress?.(
				(frames, exportId) => {
					if (activeExport.current !== job || job.cancelRequested || exportId !== job.id) return;
					const elapsedS = (Date.now() - startedAt) / 1000;
					const fractionDone = Math.min(1, frames / totalFrames);
					const estimatedTimeRemaining = fractionDone > 0 ? elapsedS / fractionDone - elapsedS : 0;
					setProgress({
						currentFrame: frames,
						totalFrames,
						percentage: fractionDone * 100,
						estimatedTimeRemaining,
					});
				},
			);
			job.unsubscribe = unsubscribeProgress;
			try {
				// The webcam background effect is applied by the compositor from the scene,
				// so the clip list needs no pre-rendering pass.
				const exportClips = clips;

				const activePro = useCommercialStore.getState().ensureLicenseValid();
				const freeExportRestricted = isFreeTierRestricted(activePro);
				const finalSceneDesc = freeExportRestricted
					? withCommercialWatermark(sceneDesc, exportClips, activePro)
					: sceneDesc;
				const sceneJson = JSON.stringify(finalSceneDesc);
				const outDims = tierOutputDims(effectiveQuality);
				if (exportClips.length === 0) {
					throw new Error(t("exportDialog.nothingToExport"));
				}
				const stats =
					format === "gif"
						? await exportGifNative(
								exportClips,
								pickedPath,
								sceneJson,
								{
									...gifOutputDims(gifSize),
									fps: gifFrameRate,
									// 0 = infinite, the historical GIF default; 1 = play once.
									loopCount: gifLoop ? 0 : 1,
								},
								job.id,
							)
						: await exportMultiNative(
								exportClips,
								pickedPath,
								sceneJson,
								{
									width: outDims?.width,
									height: outDims?.height,
									fps,
									// H.264 only. The native pipeline still encodes H.265, but nothing
									// offers it: it is software-only on Linux, slower than software on the
									// measured Macs, and the files half the players cannot open.
									codec: "h264",
									bitrate: outDims?.bitrate,
								},
								job.id,
							);
				if (activeExport.current !== job) return;
				setSavedPath(pickedPath);
				setPhase("done");
				// Reported after the export succeeded, so a cancelled or failed run never counts.
				// Main owns the whole decision; a failure here simply means no ask, which is the
				// safe direction for something that may only ever happen once.
				void window.electronAPI
					?.starPromptExportFinished?.()
					.then((result) => {
						// The same generation guard the save picker uses: a close or a newer export
						// invalidates this answer, and an IPC round trip is long enough for either to
						// have happened. Without it a late "yes" lands on a dialog that has moved on.
						if (generation !== pickerGeneration.current) return;
						if (result?.offer) setStarPrompt({ store: result.store });
					})
					.catch((err) => console.warn("[export] star prompt check failed:", err));
				toast.success(t("exportDialog.exportedVideo"), {
					description: `${pickedPath} · ${formatHms(stats.videoDurationS)} ${t("exportDialog.exportedVideoOf")} ${formatHms(stats.wallS)}`,
					action: {
						label: t("exportDialog.showInFolder"),
						// The toast is gone in five seconds; the done panel below keeps the same
						// action around for as long as the dialog is open.
						onClick: () => revealExportedFile(pickedPath),
					},
				});
			} catch (err) {
				if (activeExport.current !== job) return;
				if (err instanceof NativeBridgeRequestError && err.code === "CANCELLED") {
					setPhase("idle");
					setProgress(null);
					setError(null);
					return;
				}
				const message = exportErrorMessage(err instanceof Error ? err.message : String(err), t);
				setError(message);
				setPhase("error");
				toast.error(t("exportDialog.exportFailed"), {
					description: message,
				});
			} finally {
				unsubscribeProgress?.();
				if (activeExport.current === job) {
					activeExport.current = null;
					setCancelPending(false);
				}
			}
			return;
		}
	};

	const isBusy = phase === "rendering" || phase === "writing" || phase === "configuring";
	const pct = progress?.percentage ?? 0;
	const gifSizeLabel = GIF_SIZE_PRESETS[gifSize].label;
	const totalDurationSec = useMemo(() => {
		if (!document) return 0;
		return buildNativeClipList(document).reduce(
			(sum, clip) => sum + Math.max(0, clip.sourceEndSec - clip.sourceStartSec),
			0,
		);
	}, [document]);
	const activePlatformPreset = useMemo(
		() => PLATFORM_PRESETS.find((preset) => preset.id === selectedPlatform) ?? null,
		[selectedPlatform],
	);
	const overPlatformDuration = Boolean(
		activePlatformPreset && isDurationOverPlatformLimit(totalDurationSec, activePlatformPreset),
	);

	const applyPlatformPreset = (preset: PlatformPreset) => {
		setSelectedPlatform(preset.id);
		setFormat("mp4");
		setFps(preset.fps);
		if (!isFreeRestricted) {
			setQuality(preset.quality);
		}
		onSetAspectRatio?.(preset.aspectRatio);
	};

	const platformLabel = (id: PlatformId): string => {
		if (id === "xiaohongshu") return pick(isZh, "小红书", "Xiaohongshu");
		if (id === "bilibili") return pick(isZh, "B站", "Bilibili");
		return pick(isZh, "抖音", "Douyin");
	};

	return (
		<ModalShell
			open={open}
			onClose={handleClose}
			title={t("exportDialog.title")}
			subtitle={t("exportDialog.subtitle")}
		>
			<div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
				<section>
					<div className={styles.groupLabel}>{pick(isZh, "平台预设", "Platform Presets")}</div>
					<div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
						{PLATFORM_PRESETS.map((preset) => {
							const active = selectedPlatform === preset.id;
							return (
								<button
									type="button"
									key={preset.id}
									data-testid={`platform-preset-${preset.id}`}
									disabled={isBusy}
									onClick={() => applyPlatformPreset(preset)}
									style={{
										display: "flex",
										flexDirection: "column",
										gap: 2,
										padding: "8px 10px",
										...choiceStyle(active),
										color: "var(--fg-2)",
										cursor: "pointer",
										font: "500 12.5px/1.2 var(--font-body)",
									}}
								>
									<span style={{ color: "var(--fg)", fontWeight: 600 }}>
										{platformLabel(preset.id)}
									</span>
									<span style={{ fontSize: 11, color: "var(--fg-3)" }}>
										{preset.aspectRatio} · 1080p · {preset.fps}fps
									</span>
								</button>
							);
						})}
					</div>
					{overPlatformDuration && activePlatformPreset?.recommendedMaxDurationSec ? (
						<p
							data-testid="platform-duration-advisory"
							style={{
								margin: "8px 0 0",
								fontSize: 12,
								color: "var(--warn)",
								lineHeight: 1.4,
							}}
						>
							{pick(
								isZh,
								`当前时长 ${Math.round(totalDurationSec)}s 超过${platformLabel(activePlatformPreset.id)}建议上限（${activePlatformPreset.recommendedMaxDurationSec}s），仍可直接导出。`,
								`Duration (${Math.round(totalDurationSec)}s) exceeds ${platformLabel(activePlatformPreset.id)} recommended max (${activePlatformPreset.recommendedMaxDurationSec}s). Export is still allowed.`,
							)}
						</p>
					) : null}
				</section>

				<div
					style={{
						display: "grid",
						gridTemplateColumns: "1fr 1fr",
						gap: 8,
					}}
				>
					<FormatToggle
						active={format === "mp4"}
						label={ts("exportFormat.mp4")}
						icon={<FileVideo size={18} />}
						onClick={() => setFormat("mp4")}
						disabled={isBusy}
					/>
					<FormatToggle
						active={format === "gif"}
						label={ts("exportFormat.gif")}
						icon={<Download size={18} />}
						onClick={() => setFormat("gif")}
						disabled={isBusy}
					/>
				</div>

				{format === "mp4" ? (
					<section>
						<div className={styles.groupLabel}>{t("exportDialog.quality")}</div>
						<div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
							{QUALITY_OPTIONS.map((q) => {
								const isLockedProTier = isFreeRestricted && q.value !== "medium";
								return (
									<button
										type="button"
										key={q.value}
										disabled={isBusy}
										onClick={() => {
											if (isLockedProTier) {
												toast.info(
													pick(
														isZhNow(),
														`1080p 与原画无水印导出为「${brandNameFor(true)} Pro」专享，请先输入激活码解锁`,
														`Watermark-free 1080p and source-quality export are ${brandNameFor(false)} Pro features. Enter a license key to unlock.`,
													),
												);
												useCommercialStore.getState().setActivateModalOpen(true);
												return;
											}
											setQuality(q.value);
										}}
										style={{
											display: "flex",
											flexDirection: "column",
											gap: 2,
											padding: "10px 12px",
											...choiceStyle(effectiveQuality === q.value),
											color: "var(--fg-2)",
											cursor: "pointer",
											font: "500 13px/1 var(--font-body)",
										}}
									>
										<span
											style={{
												display: "inline-flex",
												alignItems: "center",
												justifyContent: "space-between",
												width: "100%",
												color: "var(--fg)",
												fontWeight: 600,
											}}
										>
											<span>{ts(q.labelKey)}</span>
											{isLockedProTier ? (
												<span
													style={{
														display: "inline-flex",
														alignItems: "center",
														gap: 2,
														fontSize: 10,
														color: "var(--accent)",
													}}
												>
													<Lock size={10} />
													Pro
												</span>
											) : null}
										</span>
										{(() => {
											const dims = tierOutputDims(q.value);
											if (!dims) return null;
											const isUpscale =
												smallestSource !== null && wouldUpscale(dims, smallestSource);
											return (
												<span
													style={{
														font: "500 12px var(--font-body)",
														fontVariantNumeric: "tabular-nums",
														color: isUpscale ? "var(--warn)" : "var(--muted)",
													}}
												>
													{dims.width} × {dims.height}
													{isUpscale ? ` · ${t("exportDialog.qualityUpscaleWarning")}` : ""}
												</span>
											);
										})()}
									</button>
								);
							})}
						</div>
						<div style={{ marginTop: 12 }}>
							<div className={styles.groupLabel}>{t("exportDialog.frameRate")}</div>
							<div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
								{MP4_FRAME_RATES.map((r) => (
									<button
										type="button"
										key={r}
										disabled={isBusy}
										onClick={() => setFps(r)}
										style={segStyle(fps === r)}
									>
										{r}
									</button>
								))}
							</div>
						</div>
					</section>
				) : (
					<section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
						<div>
							<div className={styles.groupLabel}>{t("exportDialog.frameRate")}</div>
							<div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
								{GIF_FRAME_RATES.map((r) => (
									<button
										type="button"
										key={r.value}
										disabled={isBusy}
										onClick={() => setGifFrameRate(r.value)}
										style={segStyle(gifFrameRate === r.value)}
									>
										{r.value} FPS
									</button>
								))}
							</div>
						</div>
						<div>
							<div className={styles.groupLabel}>{t("exportDialog.size")}</div>
							<div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
								{(Object.keys(GIF_SIZE_PRESETS) as GifSizePreset[]).map((s) => (
									<button
										type="button"
										key={s}
										disabled={isBusy}
										onClick={() => setGifSize(s)}
										style={segStyle(gifSize === s)}
									>
										{GIF_SIZE_PRESETS[s].label}
									</button>
								))}
							</div>
						</div>
						<div className={styles.paneRow} style={{ margin: 0 }}>
							<span className={styles.label}>{t("exportDialog.loopGif")}</span>
							<Toggle
								checked={gifLoop}
								ariaLabel={t("exportDialog.loopGif")}
								disabled={isBusy}
								onChange={setGifLoop}
							/>
						</div>
						<div
							style={{
								font: "500 12px/1.4 var(--font-body)",
								fontVariantNumeric: "tabular-nums",
								color: "var(--muted)",
							}}
						>
							{gifFrameRate} FPS · {gifSizeLabel} ·{" "}
							{gifLoop ? t("exportDialog.loopOn") : t("exportDialog.loopOff")}
						</div>
					</section>
				)}

				{isFreeRestricted ? (
					<div
						data-testid="export-free-tier-banner"
						style={{
							display: "flex",
							alignItems: "center",
							justifyContent: "space-between",
							gap: 10,
							padding: "9px 12px",
							borderRadius: "var(--r-md, 10px)",
							border: "1px solid var(--brand-vermilion-border, rgba(229, 72, 46, 0.35))",
							background: "var(--brand-vermilion-soft, rgba(229, 72, 46, 0.08))",
							fontSize: 12,
							color: "var(--fg-2)",
						}}
					>
						<span>
							{pick(
								isZh,
								`免费体验版导出限制 720p，且右下角附带「${BRAND_WATERMARK_TEXT}」水印`,
								`Free tier caps MP4 at 720p and adds a "${BRAND_WATERMARK_TEXT}" watermark`,
							)}
						</span>
						<button
							type="button"
							disabled={isBusy}
							onClick={() => useCommercialStore.getState().setActivateModalOpen(true)}
							style={{
								display: "inline-flex",
								alignItems: "center",
								gap: 4,
								flexShrink: 0,
								padding: "4px 10px",
								borderRadius: 999,
								border: "none",
								background: "var(--accent)",
								color: "#fff",
								fontSize: 11.5,
								fontWeight: 600,
								cursor: isBusy ? "not-allowed" : "pointer",
							}}
						>
							<Crown size={11} />
							<span>{pick(isZh, "激活 Pro 去水印", "Unlock Pro")}</span>
						</button>
					</div>
				) : (
					<div
						data-testid="export-pro-tier-banner"
						style={{
							display: "flex",
							alignItems: "center",
							gap: 6,
							padding: "7px 12px",
							borderRadius: "var(--r-md, 10px)",
							border: "1px solid var(--accent-border)",
							background: "var(--accent-soft)",
							fontSize: 12,
							fontWeight: 500,
							color: "var(--accent)",
						}}
					>
						<Crown size={13} />
						<span>
							{pick(
								isZh,
								`${brandNameFor(true)} Pro 已激活：支持 1080p / 4K 原画无水印直出`,
								`${brandNameFor(false)} Pro active: watermark-free 1080p / 4K export unlocked`,
							)}
						</span>
					</div>
				)}

				<ProgressBlock
					phase={phase}
					progress={progress}
					error={error}
					pct={pct}
					savedPath={savedPath}
					starPrompt={starPrompt}
					onAnswerStarPrompt={() => {
						// Starring and declining are the same answer here: the ask is over. Cleared
						// locally first so the block goes away on the click, not on the round trip.
						setStarPrompt(null);
						void window.electronAPI
							?.dismissStarPrompt?.()
							.catch((err) => console.warn("[export] could not record the star answer:", err));
					}}
				/>

				{cpuCompositor && phase !== "done" && (
					// Placed next to the export button, not in a toast: it has to land while
					// the user is still deciding. A CPU export renders every effect correctly
					// but takes minutes rather than seconds, and an unexplained ten-minute
					// wait reads as a hang.
					<p
						data-testid="export-cpu-warning"
						// Amber as a tint, not as the text colour: --warn text is ~2:1 on the light theme.
						style={{
							margin: "0 0 4px",
							padding: "10px 12px",
							borderRadius: 10,
							background: "var(--warn-soft)",
							fontSize: "0.8125rem",
							lineHeight: 1.4,
							color: "var(--fg-2)",
						}}
					>
						{t("cpuCompositor.exportWarning")}
					</p>
				)}

				{isFreeRestricted && phase !== "done" ? (
					<div
						style={{
							display: "flex",
							alignItems: "center",
							justifyContent: "space-between",
							gap: 10,
							padding: "8px 12px",
							borderRadius: 10,
							border: "1px solid var(--border)",
							background: "var(--surface-warm)",
							fontSize: 12,
							color: "var(--fg-2)",
						}}
					>
						<span>
							{pick(
								isZhNow(),
								`免费版导出最高 720p 且右下角含「${BRAND_WATERMARK_TEXT}」水印`,
								`Free exports are capped at 720p with a "${BRAND_WATERMARK_TEXT}" watermark`,
							)}
						</span>
						<button
							type="button"
							onClick={() => useCommercialStore.getState().setActivateModalOpen(true)}
							style={{
								display: "inline-flex",
								alignItems: "center",
								gap: 4,
								padding: "4px 8px",
								borderRadius: 6,
								border: "1px solid var(--accent)",
								background: "var(--accent-soft)",
								color: "var(--fg)",
								fontWeight: 600,
								fontSize: 11.5,
								cursor: "pointer",
								whiteSpace: "nowrap",
							}}
						>
							<Crown size={12} />
							<span>{pick(isZhNow(), "激活 Pro 去水印", "Upgrade to remove")}</span>
						</button>
					</div>
				) : null}

				<div
					style={{
						display: "flex",
						justifyContent: "flex-end",
						gap: 8,
						paddingTop: 12,
						borderTop: "1px solid var(--border-soft)",
					}}
				>
					<button
						type="button"
						className={`${styles.btn} ${styles.btnSecondary}`}
						onClick={handleCancel}
						disabled={isBusy && !(phase === "rendering" && !cancelPending)}
						aria-busy={cancelPending}
					>
						{cancelPending && <Loader2 size={14} className="animate-spin" />}
						{phase === "done" ? t("exportDialog.close") : t("exportDialog.cancel")}
					</button>
					<button
						type="button"
						className={`${styles.btn} ${styles.btnPrimary}`}
						onClick={handleStart}
						disabled={isBusy || !document}
					>
						{isBusy ? (
							<>
								<Loader2 size={14} className="animate-spin" />
								{phase === "rendering"
									? t("exportDialog.rendering")
									: phase === "writing"
										? t("exportDialog.saving")
										: t("exportDialog.starting")}
							</>
						) : (
							<>
								<Download size={14} />
								{format === "gif" ? t("exportDialog.exportGif") : t("exportDialog.exportMp4")}
							</>
						)}
					</button>
				</div>
			</div>
		</ModalShell>
	);
}

function FormatToggle({
	active,
	label,
	icon,
	onClick,
	disabled,
}: {
	active: boolean;
	label: string;
	icon: React.ReactNode;
	onClick: () => void;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			disabled={disabled}
			onClick={onClick}
			style={{
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				gap: 8,
				padding: "12px 16px",
				...choiceStyle(active),
				// Selection is conveyed by border + tinted background (like the quality
				// cards below), not by swapping text color -- `--accent-on` is meant
				// for text on a SOLID accent fill, and paired with a near-transparent
				// tint it read as near-invisible dark-on-dark text.
				color: "var(--fg)",
				cursor: "pointer",
				font: "600 14px/1 var(--font-body)",
			}}
		>
			{icon}
			{label}
		</button>
	);
}

function ProgressBlock({
	phase,
	progress,
	error,
	pct,
	savedPath,
	starPrompt,
	onAnswerStarPrompt,
}: {
	phase: Phase;
	progress: ExportProgress | null;
	error: string | null;
	pct: number;
	savedPath: string | null;
	starPrompt: { store: boolean } | null;
	onAnswerStarPrompt: () => void;
}) {
	const t = useScopedT("editor");
	// Same string as the permanent app-menu entry and the native Help menu. It lives in `common`
	// rather than in the orphaned `settings.support` block because the main process only bundles
	// `common` and `dialogs`, and one label split across two namespaces is one label that drifts.
	const tCommon = useScopedT("common");
	// Nothing to say before an export: the format is the first control on screen and
	// already picked. The old "Pick a format and press Export to start" plate was written
	// for the UI that hid the format toggle under Advanced, and stayed up through the save
	// picker where it was simply false.
	if (phase === "idle" || phase === "configuring") return null;
	if (phase === "done") {
		return (
			<div
				style={{
					padding: "16px",
					border: "1px solid var(--brand)",
					borderRadius: 12,
					background: "var(--success-soft)",
					color: "var(--fg-2)",
					font: "500 12px var(--font-body)",
					display: "flex",
					flexDirection: "column",
					alignItems: "flex-start",
					gap: 12,
				}}
			>
				<div>
					{t("exportDialog.savedTo")}{" "}
					<span style={{ fontFamily: "var(--font-mono)" }}>{savedPath}</span>
				</div>
				{savedPath ? (
					<button
						type="button"
						data-testid="export-show-in-folder"
						className={`${styles.btn} ${styles.btnSecondary}`}
						onClick={() => revealExportedFile(savedPath)}
					>
						<FolderOpen size={14} />
						{t("exportDialog.showInFolder")}
					</button>
				) : null}
				{starPrompt ? (
					<div className={styles.starPrompt} data-testid="export-star-prompt">
						<span className={styles.starPromptText}>{t("exportDialog.starPrompt")}</span>
						<div className={styles.starPromptActions}>
							<button
								type="button"
								data-testid="export-star-prompt-star"
								className={`${styles.btn} ${styles.btnSecondary}`}
								onClick={() => {
									openRepoPage();
									onAnswerStarPrompt();
								}}
							>
								<Star size={14} />
								{tCommon("actions.starOnGithub")}
							</button>
							{starPrompt.store ? (
								// Deliberately NOT an answer: rating on the Store and starring the repo
								// are different favours, and dismissing on the first would quietly cost
								// the user the second.
								<button
									type="button"
									data-testid="export-star-prompt-store"
									className={`${styles.btn} ${styles.btnSecondary}`}
									onClick={() => {
										void window.electronAPI
											?.openStoreReview?.()
											.catch((err) => console.warn("[export] could not open the Store:", err));
									}}
								>
									{t("exportDialog.rateOnStore")}
								</button>
							) : null}
							<button
								type="button"
								data-testid="export-star-prompt-no"
								className={styles.starPromptDecline}
								onClick={onAnswerStarPrompt}
							>
								{t("exportDialog.starPromptNoThanks")}
							</button>
						</div>
					</div>
				) : null}
			</div>
		);
	}
	if (phase === "error") {
		return (
			<div
				style={{
					padding: "16px",
					border: "1px solid var(--danger)",
					borderRadius: 12,
					background: "var(--danger-soft)",
					color: "var(--danger)",
					font: "500 12px var(--font-body)",
				}}
			>
				{error ?? t("exportDialog.exportFailedGeneric")}
			</div>
		);
	}
	const current = progress?.currentFrame ?? 0;
	const total = progress?.totalFrames ?? 0;
	const eta = progress?.estimatedTimeRemaining ?? 0;
	return (
		<div
			style={{
				padding: "12px 14px",
				borderRadius: 12,
				background: "color-mix(in oklab, var(--fg) 5%, transparent)",
				display: "flex",
				flexDirection: "column",
				gap: 8,
			}}
		>
			<div
				style={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
				}}
			>
				<span style={{ font: "500 13px var(--font-body)", color: "var(--fg-2)" }}>
					{phase === "writing" ? t("exportDialog.writingFile") : t("exportDialog.renderingFrames")}
				</span>
				<span
					style={{
						font: "600 13px/1 var(--font-body)",
						fontVariantNumeric: "tabular-nums",
						color: "var(--fg)",
					}}
				>
					{Math.round(pct)}%
				</span>
			</div>
			<div
				style={{
					position: "relative",
					height: 8,
					background: "var(--surface-3)",
					borderRadius: 999,
					overflow: "hidden",
				}}
			>
				<div
					style={{
						position: "absolute",
						inset: 0,
						width: `${Math.max(0, Math.min(100, pct))}%`,
						background: "var(--brand)",
						transition: "width 200ms var(--ease)",
					}}
				/>
			</div>
			<div
				style={{
					font: "400 12px/1.4 var(--font-body)",
					fontVariantNumeric: "tabular-nums",
					color: "var(--muted)",
				}}
			>
				{total > 0
					? t("exportDialog.framesEta", { current, total, eta: Math.max(0, Math.round(eta)) })
					: t("exportDialog.preparingEncoder")}
			</div>
		</div>
	);
}

/** The one selected look, shared by every choice in this dialog: accent border + accent-soft
 *  fill when picked, a soft fill otherwise. The segments used to go solid mint while the cards
 *  above them were tinted — two ways of saying "selected" on one screen. */
function choiceStyle(active: boolean): React.CSSProperties {
	return {
		border: `1px solid ${active ? "var(--accent)" : "transparent"}`,
		borderRadius: 10,
		background: active ? "var(--accent-soft)" : "color-mix(in oklab, var(--fg) 5%, transparent)",
	};
}

function segStyle(active: boolean): React.CSSProperties {
	return {
		padding: "10px 12px",
		...choiceStyle(active),
		color: active ? "var(--fg)" : "var(--fg-2)",
		cursor: "pointer",
		font: `${active ? 600 : 500} 13px/1 var(--font-body)`,
		fontVariantNumeric: "tabular-nums",
	};
}

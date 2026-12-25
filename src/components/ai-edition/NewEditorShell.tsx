import { MotionConfig } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { toFileUrl } from "@/components/video-editor/projectPersistence";
import { useEditorDialogActions } from "@/contexts/EditorDialogsContext";
import { useScopedT } from "@/contexts/I18nContext";
import { useShortcuts } from "@/contexts/ShortcutsContext";
import {
	AUDIO_ROW_EXPANSION_PX,
	computeAudioRowCount,
} from "@/lib/ai-edition/document/audioTracks";
import { createId } from "@/lib/ai-edition/document/ids";
import {
	documentAfterProbedDuration,
	PLACEHOLDER_DURATION_SEC,
} from "@/lib/ai-edition/document/timeline";
import {
	type InsertSide,
	insertDocumentWord,
	removeDocumentWords,
	setDocumentWordText,
} from "@/lib/ai-edition/document/transcript";
import {
	createSealAnnotation,
	withGuofengEffect,
	withoutGuofengEffects,
} from "@/lib/ai-edition/guofengEffects";
import { isModalOpen } from "@/lib/ai-edition/modalGuard";
import type {
	AxcutAudioTrack,
	AxcutClip,
	AxcutDocument,
	AxcutShaderEffectRange,
} from "@/lib/ai-edition/schema";
import { withPastedShaderEffect } from "@/lib/ai-edition/shaderEffects";
import { useMcpDocumentHost } from "@/lib/ai-edition/store/mcpDocumentHost";
import { saveWithDeadline, useProjectStore } from "@/lib/ai-edition/store/projectStore";
import {
	useAssetTranscriptions,
	useAutoTranscription,
	useTimelineTranscriptGate,
	useTranscriptionStore,
} from "@/lib/ai-edition/store/transcriptionStore";
import { useUndoRedoShortcuts } from "@/lib/ai-edition/store/undo";
import { future as redoStack, past as undoStack } from "@/lib/ai-edition/store/undoStack";
import { useChatPromptBus } from "@/lib/ai-edition/store/useChatPromptBus";
import { useEditorSettings } from "@/lib/ai-edition/store/useEditorSettings";
import { useSequentialTimelineOps } from "@/lib/ai-edition/store/useSequentialTimelineOps";
import { useTimeline } from "@/lib/ai-edition/store/useTimeline";
import { isGeneratedAssetId } from "@/lib/ai-edition/timeline/clip-parts";
import { mergeCloseCuts } from "@/lib/ai-edition/timeline/cut-breath";
import { newRegionDurationSec } from "@/lib/ai-edition/timeline/newRegionDuration";
import {
	annotationTrackPills,
	packRegionRows,
	REGION_ROW_STEP_PX,
} from "@/lib/ai-edition/timeline/regionTracks";
import {
	dropTrimPillsByIds,
	trimAppliesToClip,
	ventilateTimelineSpanToTrims,
} from "@/lib/ai-edition/timeline/trim-mapping";
import {
	locateVirtualPosition,
	totalVirtualDuration,
} from "@/lib/ai-edition/timeline/virtual-preview";
import { firstTimelineBusyView } from "@/lib/ai-edition/transcription/status";
import { matchesShortcut } from "@/lib/shortcuts";
import { runWithViewTransition } from "@/lib/viewTransition";
import { nativeBridgeClient } from "@/native";
import type { AiEditionProjectSummary, AiEditionRecordingsDisposal } from "@/native/contracts";
import { resolveVisibleClips } from "@/native/sceneDescription";
import { useNativePlaybackSync } from "@/native/useNativePlaybackSync";
import { CommercialLicenseModal } from "./CommercialLicenseModal";
import { ExportDialog } from "./ExportDialog";
import { importProjectFile } from "./importProjectFile";
import { insertionsEnabled } from "./insertionsEnabled";
import { ChatStripPanel } from "./LeftPanel";
import {
	EditClipModal,
	NewProjectModal,
	OpenProjectModal,
	type StartingPoint,
	UnsavedChangesModal,
	type UnsavedChoice,
} from "./Modals";
import { MomoPromptPanel } from "./momo/MomoPromptPanel";
import { MomoSidebar } from "./momo/MomoSidebar";
import { MomoStylePanel } from "./momo/MomoStylePanel";
import { MomoTimeline } from "./momo/MomoTimeline";
import { MomoTopBar } from "./momo/MomoTopBar";
import { MomoViewport } from "./momo/MomoViewport";
import {
	type DemoSnapshot,
	exportDemoCanvasFrame,
	extractVideoFilmstripFrames,
	interpretMomoDirective,
	probeBrowserMediaFile,
} from "./momo/studioActions";
import {
	AI_SAMPLE_PROMPTS,
	DEMO_AUDIO_CLIPS,
	DEMO_OVERLAY_CLIPS,
	DEMO_VIDEO_CLIPS,
	FILTER_OPTIONS,
	MOMO_ASSETS,
	STYLE_OPTIONS,
} from "./momo/studioData";
import type {
	AspectFormat,
	CanvasTool,
	GenerationMode,
	MomoAudioClip,
	MomoOverlayClip,
	MomoVideoClip,
	QualityTier,
	RailSection,
} from "./momo/types";
import { Preview } from "./Preview";
import { importPendingRecording, maybeSaveFreshRecordingAutoZooms } from "./recordingImport";
import { UserAuthModal } from "./UserAuthModal";
import { AddAudioLayerDialog } from "./v4/AddAudioLayerDialog";
import { type EditorMode } from "./v4/EditorTopBar";
import { type Facet, FloatingInspector } from "./v4/FloatingInspector";
import { MediaStage } from "./v4/MediaStage";
import { RecStage } from "./v4/RecStage";

interface SeekTarget {
	timeSec: number;
	isSource?: boolean;
	requestId: number;
	preservePlayback?: boolean;
}

/**
 * Renders nothing. Exists purely so the per-frame `currentTimeSec` subscription
 * that feeds the native transport lives in a LEAF instead of in the shell.
 *
 * `currentTimeSec` is rewritten on every animation frame during playback
 * (VirtualPreview's rAF tick → onTimeChange → setCurrentTime). Reading it
 * directly in NewEditorShell re-rendered the entire editor — timeline, clips,
 * waveforms, inspector, preview — 60×/s, which is what made the playhead and
 * the transcript cue point stutter: the whole tree had to commit before the
 * playhead's own DOM node moved. Everything that genuinely needs the live
 * playhead now subscribes to it where it is actually rendered (PlayheadOverlay,
 * TransportBar, Preview, TranscriptPane, NativeCompositorOverlay, and this
 * component); the shell itself reads it imperatively via getState() in the
 * handlers that need it. The store write cadence is unchanged — `currentTimeSec`
 * is still the source of truth, still updated every frame.
 */
// Stable empty list: a fresh `[]` each render would churn the preview's audio
// element set on every playhead tick.
const NO_AUDIO_TRACKS: AxcutAudioTrack[] = [];

function NativePlaybackSync({
	visibleClips,
	clips,
	playUneditedTimeline,
}: {
	visibleClips: AxcutClip[];
	clips: AxcutClip[];
	playUneditedTimeline: boolean;
}) {
	const playing = useProjectStore((s) => s.playing);
	const currentTimeSec = useProjectStore((s) => s.currentTimeSec);
	// The native stream follows the edited timeline except while a voiceover records.
	// `currentTimeSec` always stays on the raw ruler, including during playback.
	useNativePlaybackSync(
		playing,
		currentTimeSec,
		playUneditedTimeline ? clips : visibleClips,
		clips,
	);
	return null;
}

export const DEFAULT_TIMELINE_HEIGHT_PX = 392;
export const MIN_TIMELINE_HEIGHT_PX = 160;
export const MAX_TIMELINE_HEIGHT_PX = 560;
/** The Effects lane's height (`.tlLane`: 24px and a 5px margin), added while the project has an
 *  effect: the lane only shows then (`V4Timeline`). */
export const EFFECT_LANE_EXPANSION_PX = 29;

/**
 * What one `loadedmetadata` event does, from the front of the write queue.
 *
 * Exported because it is only reachable from outside the component: the event
 * arrives through Preview, PreviewCanvas, VirtualPreview and a real `<video>`
 * decoding real media, which no test environment here provides. The decision
 * itself lives in `documentAfterProbedDuration`, and is tested next to it.
 *
 * Every store read is at call time, not from a closure. By the time this runs the
 * document may have moved on, and `originatingProjectId` is what says whether it
 * moved to a different project.
 */
export async function runLoadedMetadataWrite(
	durationSec: number,
	assetId: string,
	originatingProjectId: string | undefined,
	deps: {
		/** Defaults to the real auto-zoom pass; injected in tests. */
		autoZoom?: (document: AxcutDocument) => Promise<unknown>;
		saveTimeoutMs?: number;
	} = {},
): Promise<void> {
	// ponytail: WebM recordings from MediaRecorder report NaN/Infinity until the
	// main-process EBML fix lands. Seed against a placeholder so the timeline never
	// gets stuck empty; `documentAfterProbedDuration` is what refuses to write it over
	// a length something already measured. Auto-zoom is not fooled by it either --
	// `hasProbedDurationForPendingAsset` asks the CLIPS, not the asset, and a clip
	// still sitting at the placeholder reads as waiting.
	const finite = Number.isFinite(durationSec) && durationSec > 0;
	const knownSec = finite ? durationSec : PLACEHOLDER_DURATION_SEC;
	const state = useProjectStore.getState();
	// The placeholder exists so the FIRST clip is not empty, nothing more. Once a
	// timeline is there, a length nothing measured has nothing to fold in -- and
	// re-applying it to a clip already sitting at it means a `history: false` write on
	// every metadata event for the same unmeasured take.
	const next =
		finite || state.document?.timeline.clips.length === 0
			? documentAfterProbedDuration(state.document, assetId, knownSec, originatingProjectId)
			: null;
	if (next) {
		// `history: false`: this is the probed duration being folded into the document
		// on load, not something the user did — an undo landing on it would empty their
		// timeline. Auto-zoom below is a later, undoable suggestion.
		//
		// Awaited so the queue can serialise it, but bounded: `saveDocument` awaits the
		// bridge with no deadline of its own and never rejects, so a main process that
		// stops answering would hold this queue slot — and every edit behind it — for
		// the life of the renderer. The abandoned write is safe to let go of.
		await saveWithDeadline(state.saveDocument(next, { history: false }), deps.saveTimeoutMs);
	}
	// Re-checked rather than assumed: the await above is exactly when a project
	// switch lands, and the check inside the decision spoke only for the document as
	// it was before it. Handing the auto-zoom pass another project's document would
	// not write zooms into it — `canApplyFreshRecordingAutoZooms` refuses a document
	// that does not hold the pending recording — but the passes before that check DO
	// clear the pending flag on what they are given, so the take that was actually
	// imported would silently lose its auto-zoom. A closed project ends the step for
	// the same reason: there is nothing left this event belongs to.
	const settled = useProjectStore.getState().document;
	if (!settled || settled.project.id !== originatingProjectId) return;
	// A document with no assets has no take to suggest zooms for. The auto-zoom pass
	// would refuse it anyway; not calling it keeps "nothing to do" meaning nothing.
	if (settled.assets.length === 0) return;
	await (deps.autoZoom ?? maybeSaveFreshRecordingAutoZooms)(settled);
}

export function NewEditorShell() {
	const te = useScopedT("editor");
	useMcpDocumentHost();
	const document = useProjectStore((s) => s.document);
	const projectId = useProjectStore((s) => s.projectId);
	const dirty = useProjectStore((s) => s.dirty);
	const createProject = useProjectStore((s) => s.createProject);
	const setCurrentTime = useProjectStore((s) => s.setCurrentTime);
	const setSourceDuration = useProjectStore((s) => s.setSourceDuration);
	const loadProject = useProjectStore((s) => s.loadProject);
	const saveDocument = useProjectStore((s) => s.saveDocument);
	// Single source of truth for transport state (was local useState here AND, separately
	// and unused, in VirtualPreview — two copies independently wired to the same <video>
	// events could disagree, see the "stops at clip end" fix history). Anything that needs
	// to know or drive playback reads/writes this store field now, not a component-local copy.
	const playing = useProjectStore((s) => s.playing);
	const setPlaying = useProjectStore((s) => s.setPlaying);

	const [seekTarget, setSeekTarget] = useState<SeekTarget | null>(null);
	const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
	// v4 shell: three modes (Media / Edit / Rec), a collapsible agent (chat)
	// column, and a floating facet inspector over the stage.
	const [mode, setMode] = useState<EditorMode>("edit");
	const handleModeChange = useCallback(
		(nextMode: EditorMode) => {
			if (nextMode === mode) return;
			runWithViewTransition(() => setMode(nextMode));
		},
		[mode],
	);
	const [chatOpen, setChatOpen] = useState(false);
	const [inspectorOpen, setInspectorOpen] = useState(false);
	const pendingChatPrompt = useChatPromptBus((s) => s.pending);
	useEffect(() => {
		if (pendingChatPrompt) {
			setChatOpen(true);
		}
	}, [pendingChatPrompt]);
	const [chatWidthPx] = useState(() => Number(localStorage.getItem("os-editor-chat-width")) || 292);
	void chatWidthPx;
	const { settings: editorSettings, set: updateEditorSettings } = useEditorSettings();
	const addAsset = useProjectStore((s) => s.addAsset);
	const storeCurrentTimeSec = useProjectStore((s) => s.currentTimeSec);

	// 1:1 MOMO workbench state (drives both idle showcase & real Openscreen project)
	const [activeTool, setActiveTool] = useState<CanvasTool>("select");
	const [manualTextOverlay, setManualTextOverlay] = useState(false);
	const [demoCaptionText, setDemoCaptionText] = useState("纸雀 · 一键生成智能演示片");
	const [bookmarkedTimes, setBookmarkedTimes] = useState<number[]>([29]);
	const [selectedStyleId, setSelectedStyleId] = useState("origami-frame");
	const [selectedFilterId, setSelectedFilterId] = useState("soft-blur");
	const [customCoverWallpaper, setCustomCoverWallpaper] = useState<string>(() => {
		try {
			return globalThis.localStorage?.getItem?.("zhique.customCoverWallpaper.v1") || "#0F1115";
		} catch {
			return "#0F1115";
		}
	});
	const [promptMode, setPromptMode] = useState<GenerationMode>("video");
	const [draftScript, setDraftScript] = useState("");
	const [aspectFormat, setAspectFormat] = useState<AspectFormat>("4:3");
	const [qualityTier, setQualityTier] = useState<QualityTier>("4K · 专业版");
	const [demoVideoClips, setDemoVideoClips] = useState<MomoVideoClip[]>(DEMO_VIDEO_CLIPS);
	const [demoAudioClips, setDemoAudioClips] = useState<MomoAudioClip[]>(DEMO_AUDIO_CLIPS);
	const [demoOverlayClips, setDemoOverlayClips] = useState<MomoOverlayClip[]>(DEMO_OVERLAY_CLIPS);
	const [activeTrackType, setActiveTrackType] = useState<"video" | "audio" | "overlay">("video");
	const [selectedDemoVideoId, setSelectedDemoVideoId] = useState("v-2");
	const [selectedDemoAudioId, setSelectedDemoAudioId] = useState("a-2");
	const [selectedDemoOverlayId, setSelectedDemoOverlayId] = useState("o-2");
	const [demoTimeSec, setDemoTimeSec] = useState(29);
	const demoTimeSecRef = useRef(demoTimeSec);
	demoTimeSecRef.current = demoTimeSec;
	const [demoPlaying, setDemoPlaying] = useState(false);
	const [compactZoom, setCompactZoom] = useState(false);
	const [demoPast, setDemoPast] = useState<DemoSnapshot[]>([]);
	const [demoFuture, setDemoFuture] = useState<DemoSnapshot[]>([]);
	const webVideoInputRef = useRef<HTMLInputElement | null>(null);
	const webAudioInputRef = useRef<HTMLInputElement | null>(null);
	const demoAudioRef = useRef<HTMLAudioElement | null>(null);

	const snapshotDemoState = useCallback(
		(): DemoSnapshot => ({
			videoClips: demoVideoClips,
			audioClips: demoAudioClips,
			overlayClips: demoOverlayClips,
			styleId: selectedStyleId,
			filterId: selectedFilterId,
			captionText: demoCaptionText,
		}),
		[
			demoVideoClips,
			demoAudioClips,
			demoOverlayClips,
			selectedStyleId,
			selectedFilterId,
			demoCaptionText,
		],
	);

	const pushDemoHistory = useCallback(() => {
		const snap = snapshotDemoState();
		setDemoPast((prev) => [...prev.slice(-39), snap]);
		setDemoFuture([]);
	}, [snapshotDemoState]);

	const runDemoUndo = useCallback(() => {
		setDemoPast((prev) => {
			if (prev.length === 0) return prev;
			const target = prev[prev.length - 1];
			setDemoFuture((f) => [snapshotDemoState(), ...f.slice(0, 39)]);
			setDemoVideoClips(target.videoClips);
			setDemoAudioClips(target.audioClips);
			setDemoOverlayClips(target.overlayClips);
			setSelectedStyleId(target.styleId);
			setSelectedFilterId(target.filterId);
			setDemoCaptionText(target.captionText);
			toast.success("已撤销上一步操作");
			return prev.slice(0, -1);
		});
	}, [snapshotDemoState]);

	const runDemoRedo = useCallback(() => {
		setDemoFuture((prev) => {
			if (prev.length === 0) return prev;
			const [target, ...rest] = prev;
			setDemoPast((p) => [...p.slice(-39), snapshotDemoState()]);
			setDemoVideoClips(target.videoClips);
			setDemoAudioClips(target.audioClips);
			setDemoOverlayClips(target.overlayClips);
			setSelectedStyleId(target.styleId);
			setSelectedFilterId(target.filterId);
			setDemoCaptionText(target.captionText);
			toast.success("已重做操作");
			return rest;
		});
	}, [snapshotDemoState]);
	const [timelineBaseHeightPx, setTimelineBaseHeightPx] = useState(() => {
		const raw = localStorage.getItem("os-editor-timeline-height");
		// One-time migration: if legacy 308px default exists without the migration marker,
		// migrate it once to DEFAULT_TIMELINE_HEIGHT_PX so existing users see all lanes,
		// but allow them to intentionally choose 308px in the future.
		// Also migrate intermediate 344px default to DEFAULT_TIMELINE_HEIGHT_PX.
		const migrated = localStorage.getItem("os-editor-timeline-height-migrated");
		if (!migrated && (!raw || Number(raw) === 308 || Number(raw) === 344)) {
			localStorage.setItem("os-editor-timeline-height-migrated", "true");
			localStorage.setItem("os-editor-timeline-height", String(DEFAULT_TIMELINE_HEIGHT_PX));
			return DEFAULT_TIMELINE_HEIGHT_PX;
		}
		if (raw === "344") {
			localStorage.setItem("os-editor-timeline-height", String(DEFAULT_TIMELINE_HEIGHT_PX));
			return DEFAULT_TIMELINE_HEIGHT_PX;
		}
		const val = raw ? Number(raw) : 0;
		if (!val) {
			return DEFAULT_TIMELINE_HEIGHT_PX;
		}
		return Math.min(MAX_TIMELINE_HEIGHT_PX, Math.max(MIN_TIMELINE_HEIGHT_PX, val));
	});

	// The timeline height automatically expands by AUDIO_ROW_EXPANSION_PX (+29px)
	// whenever the project transitions between 1 and 2 stacked audio rows (e.g. voiceover + music).
	const audioRowCount = useMemo(
		() => computeAudioRowCount(document?.audioTracks ?? []),
		[document?.audioTracks],
	);
	const hasEffects = (document?.shaderEffectRanges?.length ?? 0) > 0;
	const extraAudioHeightPx = Math.max(0, audioRowCount - 1) * AUDIO_ROW_EXPANSION_PX;
	const annotationRowCount = useMemo(
		() => packRegionRows(annotationTrackPills(document?.annotations ?? [])).rowCount,
		[document?.annotations],
	);
	const extraAnnotationHeightPx = (annotationRowCount - 1) * REGION_ROW_STEP_PX;
	const extraLaneHeightPx =
		extraAudioHeightPx + extraAnnotationHeightPx + (hasEffects ? EFFECT_LANE_EXPANSION_PX : 0);
	const timelineHeightPx = Math.min(
		MAX_TIMELINE_HEIGHT_PX,
		Math.max(MIN_TIMELINE_HEIGHT_PX, timelineBaseHeightPx + extraLaneHeightPx),
	);
	const [facet, setFacet] = useState<Facet>("effects");
	const [openProjectOpen, setOpenProjectOpen] = useState(false);
	const [newProjectOpen, setNewProjectOpen] = useState(false);
	// Crop + trim in/out both live in EditClipModal now (per-clip), reachable
	// from the timeline (double-click / pencil icon) and the inspector's
	// "Edit clip" rail button — a single shell-level instance instead of one
	// mounted per trigger site.
	const [editClipTarget, setEditClipTarget] = useState<AxcutClip | null>(null);
	const [exportOpen, setExportOpen] = useState(false);
	const [stylePanelCollapsed, setStylePanelCollapsed] = useState<boolean>(() => {
		try {
			return globalThis.localStorage?.getItem?.("zhique.stylePanelCollapsed.v1") === "true";
		} catch {
			return false;
		}
	});
	const [aiSidebarWidth, setAiSidebarWidth] = useState<number>(() => {
		try {
			const raw = Number(globalThis.localStorage?.getItem?.("zhique.aiSidebarWidth.v1"));
			if (Number.isFinite(raw) && raw >= 260 && raw <= 480) return Math.round(raw);
		} catch {
			// ignore storage read errors
		}
		return 292;
	});
	const handleAiSidebarResizeStart = useCallback(
		(event: React.PointerEvent<HTMLDivElement>) => {
			event.preventDefault();
			const startX = event.clientX;
			const startWidth = aiSidebarWidth;
			let latestWidth = startWidth;
			const onMove = (moveEvent: PointerEvent) => {
				latestWidth = Math.max(
					260,
					Math.min(480, Math.round(startWidth + (startX - moveEvent.clientX))),
				);
				setAiSidebarWidth(latestWidth);
			};
			const onUp = () => {
				window.removeEventListener("pointermove", onMove);
				window.removeEventListener("pointerup", onUp);
				try {
					globalThis.localStorage?.setItem?.("zhique.aiSidebarWidth.v1", String(latestWidth));
				} catch {
					// ignore storage write errors
				}
			};
			window.addEventListener("pointermove", onMove);
			window.addEventListener("pointerup", onUp);
		},
		[aiSidebarWidth],
	);
	const [unsavedPrompt, setUnsavedPrompt] = useState<{
		action: "close" | "new" | "open" | "record";
		resolve: (choice: UnsavedChoice) => void;
	} | null>(null);
	const { shortcuts, isMac, openConfig: openShortcutsConfig } = useShortcuts();
	// The actions half of the dialog context, not the section: this component only ever *opens*
	// one, and subscribing it to the open state would re-render the whole editor — timeline,
	// preview, transport — twice per dialog interaction. Whether a dialog is open is a question
	// for `isModalOpen`, which answers for every modal rather than for this context's one.
	const { openDialog } = useEditorDialogActions();
	// Transcription is local and every transcript-driven feature (Smart cuts,
	// captions, the transcript pane) needs one, so the editor produces them by
	// itself instead of waiting for the user to find the button. This hook is
	// the ONLY place the background pass is driven from — see transcriptionStore.
	useAutoTranscription();
	const requestTimelineTranscripts = useTranscriptionStore((s) => s.requestTimelineTranscripts);
	// Resolved over the assets the TIMELINE plays, not over the primary asset: in
	// a recording project the primary asset is the screen capture, which is
	// routinely silent, and keying the transcript pane off it made the pane claim
	// "no audio track" for a project whose actual footage was mid-transcription.
	const transcriptGate = useTimelineTranscriptGate();
	// Per asset, for the transcript pane: only the block whose transcript is
	// actually being rewritten goes read-only. The gate answers "may a
	// transcript-dependent ACTION run?", which is a different question.
	const transcriptions = useAssetTranscriptions();
	const busyAssetIds = useMemo(
		() =>
			Object.values(transcriptions)
				.filter((v) => v.status === "running" || v.status === "queued")
				.map((v) => v.assetId),
		[transcriptions],
	);
	// For the pane-level busy label: timeline-scoped like the gate, so an
	// off-timeline job cannot relabel controls the gate keeps enabled.
	const timelineBusyView = useMemo(
		() => firstTimelineBusyView(document, transcriptions),
		[document, transcriptions],
	);
	const tl = useTimeline();
	// An undo only puts the restored document back in the store and marks it dirty,
	// so without this the reverted state never reached disk: close the window and the
	// edit the user just undid came back. `history: false` is load-bearing — a
	// recording save here would push the restored document straight back onto the
	// stack and clear the redo the undo had just created.
	const { runUndo, runRedo } = useUndoRedoShortcuts(() => {
		const doc = useProjectStore.getState().document;
		if (doc) void useProjectStore.getState().saveDocument(doc, { history: false });
	});
	const [copiedClipId, setCopiedClipId] = useState<string | null>(null);
	const [projectSummaries, setProjectSummaries] = useState<AiEditionProjectSummary[]>([]);
	const seekSeqRef = useRef(0);
	const initRef = useRef(false);

	// Dev-only: expose the project store so the browser preview harness can
	// seed a populated document for design QA. Tree-shaken out of prod builds.
	if (import.meta.env.DEV) {
		(window as unknown as { __osProjectStore?: typeof useProjectStore }).__osProjectStore =
			useProjectStore;
	}

	// ponytail: serialise timeline-edit saves so two rapid Backspaces
	// don't race each other's save and overwrite one another in the
	// store. The hook reads the doc inside the chain (after awaiting the
	// previous save) — see its source for the race this fixes.
	// Only `enqueue` now: the two trim handlers were the last callers of `apply`, and both
	// read the document inside the chain so a cut cannot be overwritten by a word edit
	// landing between the read and the save. The `add_trim_range` / `remove_trim_range` ops
	// stay for the agent, which addresses clips rather than moments.
	const { enqueue: enqueueTimelineWrite } = useSequentialTimelineOps({
		fallbackDocument: document,
		saveDocument,
	});

	const promptUnsaved = useCallback(
		(action: "close" | "new" | "open" | "record"): Promise<UnsavedChoice> => {
			if (!dirty) return Promise.resolve("discard");
			return new Promise<UnsavedChoice>((resolve) => {
				setUnsavedPrompt({ action, resolve });
			});
		},
		[dirty],
	);

	const primaryAssetPath =
		document?.assets.find((a) => a.id === document.project.primaryAssetId)?.originalPath ?? null;
	void primaryAssetPath;
	const clips: AxcutClip[] = document?.timeline.clips ?? [];
	const visibleClips = useMemo(() => (document ? resolveVisibleClips(document) : []), [document]);
	const hasProject = Boolean(document);
	const hasAsset = projectId !== null && (document?.assets.length ?? 0) > 0;
	const project = document?.project
		? {
				id: document.project.id,
				title: document.project.title,
				updatedAt: new Date().toISOString(),
			}
		: null;

	// refresh project list when the Open Project modal is open
	useEffect(() => {
		if (!openProjectOpen) return;
		void (async () => {
			try {
				const next = await nativeBridgeClient.aiEdition.listProjects();
				setProjectSummaries(next);
			} catch {
				// ponytail: silent
			}
		})();
	}, [openProjectOpen]);

	// Auto-load project recording session on mount
	useEffect(() => {
		if (initRef.current) return;
		initRef.current = true;
		void (async () => {
			if (!window.electronAPI) return;
			try {
				if (await importPendingRecording((warning) => toast.warning(warning))) {
					toast.success("Recording added to a new project");
					return;
				}
			} catch (err) {
				toast.error("Could not auto-create project from recording", {
					description: err instanceof Error ? err.message : String(err),
				});
				return;
			}
			// ponytail: no recording waiting — restore the user's most recent
			// project. The browser-shim's listProjects returns the seeded
			// `browser-shim-projects` entries, so e2e tests can land directly in a
			// populated editor; for real Electron users this is the expected "open
			// last project on launch" UX — and, now that the recording hand-off is
			// consumed on import, it is also what reopening the editor after a
			// recording lands on: the project that recording went into, settings and
			// all, instead of a second project on the same file.
			try {
				const projects = await nativeBridgeClient.aiEdition.listProjects();
				console.info("[editor] listProjects returned", projects);
				if (projects.length > 0) {
					console.info("[editor] auto-loading project", projects[0].id);
					await loadProject(projects[0].id);
					const state = useProjectStore.getState();
					console.info(
						"[editor] post-loadProject status=",
						state.status,
						"error=",
						JSON.stringify(state.error),
						"doc=",
						state.document ? "loaded" : "null",
					);
				}
			} catch (e) {
				console.warn("[editor] auto-load failed", e);
			}
		})();
	}, [loadProject]);

	// Warn on close when dirty
	useEffect(() => {
		const onBeforeUnload = (e: BeforeUnloadEvent) => {
			if (useProjectStore.getState().dirty) {
				e.preventDefault();
				e.returnValue = "";
			}
		};
		window.addEventListener("beforeunload", onBeforeUnload);
		return () => window.removeEventListener("beforeunload", onBeforeUnload);
	}, []);

	// Electron close interception
	useEffect(() => {
		if (!window.electronAPI) return;

		// 1. Sync dirty state to Electron main process
		window.electronAPI.setHasUnsavedChanges(dirty);
	}, [dirty]);

	useEffect(() => {
		if (!window.electronAPI) return;

		// 2. Handle request-close-confirm from Electron
		const unsubCloseConfirm = window.electronAPI.onRequestCloseConfirm(() => {
			void (async () => {
				const choice = await promptUnsaved("close");
				if (choice === "discard") {
					window.electronAPI.sendCloseConfirmResponse("discard");
				} else if (choice === "save") {
					window.electronAPI.sendCloseConfirmResponse("save");
				} else {
					window.electronAPI.sendCloseConfirmResponse("cancel");
				}
			})();
		});

		// 3. Handle request-save-before-close from Electron
		const unsubSaveBeforeClose = window.electronAPI.onRequestSaveBeforeClose(async () => {
			const doc = useProjectStore.getState().document;
			// The store already toasted the reason; answering false is what keeps the
			// window open on top of it.
			if (doc) return await saveDocument(doc, { history: true });
			return true;
		});

		return () => {
			unsubCloseConfirm?.();
			unsubSaveBeforeClose?.();
		};
	}, [promptUnsaved, saveDocument]);

	const videoSources = useMemo(() => {
		if (!document) return [];
		// Every asset, insertions included — an insertion is a clip on an asset with a real
		// path. A file the save has not written yet simply fails to load, and the player
		// reports it the way it reports any unreadable source: the edit stands, the picture
		// catches up on the next save.
		return document.assets.map((asset) => ({
			id: asset.id,
			filePath: /^(https?|blob|data):/.test(asset.originalPath) ? undefined : asset.originalPath,
			// Real Electron assets are filesystem paths and go through toFileUrl.
			// In the browser preview an asset can already point at an http(s)/
			// blob/data URL served by Vite; toFileUrl would mangle those into a
			// broken file:// URL, so pass web URLs through untouched.
			src: /^(https?|blob|data):/.test(asset.originalPath)
				? asset.originalPath
				: toFileUrl(asset.originalPath),
			label: asset.label,
		}));
	}, [document]);

	const handleLoadedMetadata = useCallback(
		(durationSec: number, assetId: string) => {
			setSourceDuration(
				Number.isFinite(durationSec) && durationSec > 0 ? durationSec : PLACEHOLDER_DURATION_SEC,
			);
			// Read before queueing: this is the project the event belongs to.
			const originatingProjectId = useProjectStore.getState().document?.project.id;
			// On the shared write queue, and reading the document inside it. Folding a
			// probed duration in is a read-modify-write of the whole document, which is
			// what `useSequentialTimelineOps` exists for -- its header says anything that
			// reads the doc and saves it back belongs there. Off the queue, `getState()`
			// returns the PRE-edit document while a user's save is still in flight (the
			// store is only written once the bridge answers), and the full snapshot built
			// from it lands after theirs and takes their edit with it.
			//
			// The auto-zoom pass goes on the same queued task rather than after it, so a
			// fresh take's suggestions are serialised against user edits too.
			void enqueueTimelineWrite(() =>
				runLoadedMetadataWrite(durationSec, assetId, originatingProjectId),
			);
		},
		[setSourceDuration, enqueueTimelineWrite],
	);

	const handleSeek = useCallback(
		(timeSec: number, preservePlayback?: boolean) => {
			setCurrentTime(timeSec);
			setSeekTarget({
				timeSec,
				isSource: false,
				requestId: ++seekSeqRef.current,
				preservePlayback,
			});
		},
		[setCurrentTime],
	);

	const handleTimeChange = useCallback(
		(timeSec: number) => {
			setCurrentTime(timeSec);
		},
		[setCurrentTime],
	);

	// Same race as `useSequentialTimelineOps` — see that file's header. `insertClipAt` is a
	// read-modify-write of the whole document, so two adds in flight at once both read the
	// pre-insert doc and the second `saveDocument` clobbers the first, silently dropping a
	// clip. Two adds is one double-click on **Add to timeline** (the button has no pending
	// state) or two quick drags.
	//
	// It goes on that hook's queue rather than one of its own: a second queue serialises
	// adds against adds and nothing else, so an add still clobbers a trim landing at the
	// same moment. It can't route through `apply()` — inserting a clip is not an
	// AxcutTimelineOperation, it carries its own background duration probe — hence
	// `enqueue`, which is the same chain without that constraint.
	//
	// The append index is read INSIDE the chain for the same reason the doc is: off the
	// closure, `clips.length` stays frozen at the last render, so the second add lands
	// before the first instead of after it.
	const handleDropAsset = useCallback(
		(assetId: string) =>
			enqueueTimelineWrite(() => {
				const doc = useProjectStore.getState().document;
				// An audio asset has no video, so it must never become a clip (issue
				// #350) — it goes on the audio lane as a track. Adding it "to the
				// timeline" reuses its existing track if it already has one (importing
				// already placed one) so the same file can't stack up duplicate lanes.
				if (doc?.assets.find((a) => a.id === assetId)?.kind === "audio") {
					if (doc.audioTracks.some((t) => t.assetId === assetId)) return Promise.resolve();
					return tl.addAudioTrack(assetId).then(() => undefined);
				}
				const at = doc?.timeline.clips.length ?? 0;
				return tl.insertClipAt(assetId, at);
			}).catch((error) => {
				toast.error(te("mediaStage.couldNotAddAsset"), {
					description: error instanceof Error ? error.message : String(error),
				});
				throw error;
			}),
		[tl, te, enqueueTimelineWrite],
	);

	// Ref so the 'ended' listener below always sees the latest clips without tearing
	// down and re-registering the DOM listener on every document change. (The playhead
	// it also needs is read straight off the store at call time — see NativePlaybackSync
	// above for why nothing in this component subscribes to it.)
	const clipsForEndedRef = useRef(clips);
	clipsForEndedRef.current = clips;

	// ponytail: the transport bar (play/pause, prev/next, loop, fullscreen)
	// lives in the timeline header now, not under the preview canvas — it
	// needs the video element, so this state/these handlers moved up here
	// from Preview.tsx to be shared with Bottombar.
	useEffect(() => {
		const el = videoElement;
		if (!el) return;
		const onPlay = () => setPlaying(!el.paused);
		const onPause = () => setPlaying(!el.paused);
		// BUG corrigé : ce listener écoutait le même événement DOM natif 'ended' que le
		// onEnded interne de VirtualPreview.tsx, sans la moindre logique multi-clip — il
		// mettait TOUJOURS `playing` à false, y compris quand VirtualPreview venait
		// juste d'enchaîner sur le clip suivant (les deux listeners réagissent au même
		// événement, indépendamment). Deux endroits qui décident chacun de leur côté si
		// la lecture doit s'arrêter = exactement le genre de duplication qui casse selon
		// le chemin UX emprunté. On applique ici le même critère "y a-t-il un clip
		// suivant ?" que VirtualPreview — seul point de
		// vérité pour "y a-t-il encore de la timeline à jouer".
		const onEnded = () => {
			if (!el.paused) return;
			const playhead = useProjectStore.getState().currentTimeSec;
			const duration = totalVirtualDuration(clipsForEndedRef.current);
			const isAtEnd = duration > 0 && playhead >= duration - 0.1;
			const hasNextClip = clipsForEndedRef.current.some((c) => c.timelineStartSec > playhead + 0.1);
			if (isAtEnd && !hasNextClip) setPlaying(false);
		};
		el.addEventListener("play", onPlay);
		el.addEventListener("pause", onPause);
		el.addEventListener("ended", onEnded);
		setPlaying(!el.paused);
		return () => {
			el.removeEventListener("play", onPlay);
			el.removeEventListener("pause", onPause);
			el.removeEventListener("ended", onEnded);
		};
		// setPlaying is a stable Zustand action reference (never recreated), so listing it
		// here doesn't cause this effect to re-subscribe on every playhead tick.
	}, [videoElement, setPlaying]);

	const togglePlay = useCallback(() => {
		if (!videoElement) return;
		if (videoElement.paused) {
			const playhead = useProjectStore.getState().currentTimeSec;
			const duration = totalVirtualDuration(clipsForEndedRef.current);
			const endPos = locateVirtualPosition(clipsForEndedRef.current, duration);
			const currentPos = locateVirtualPosition(clipsForEndedRef.current, playhead);
			const hasNextClip = clipsForEndedRef.current.some((c) => c.timelineStartSec > playhead + 0.1);
			const isAtEnd =
				duration > 0 &&
				playhead >= duration - 0.05 &&
				!hasNextClip &&
				currentPos?.clip.id === endPos?.clip.id;
			if (isAtEnd) {
				handleSeek(0, true);
				const startPos = locateVirtualPosition(clipsForEndedRef.current, 0);
				if (startPos && startPos.clip.assetId === endPos?.clip.assetId) {
					try {
						videoElement.currentTime = startPos.sourceTimeSec;
					} catch {
						// media metadata not ready yet
					}
				}
			}
			// Same catch as VirtualPreview's: `play()` rejects on the autoplay policy
			// or when a new load interrupts it, and the store's `playing` flag is
			// driven by the element's own play/pause listeners above — so a rejection
			// leaves nothing to reconcile, it just must not escape unhandled.
			void videoElement.play().catch(() => {
				// swallow: rejection just means playback never started
			});
		} else {
			videoElement.pause();
		}
	}, [videoElement, handleSeek]);

	// "Transcribe now" from the transcript pane. The run itself belongs to the
	// transcription store (it owns the queue, the toasts and the failure
	// bookkeeping) — all the shell adds is bringing the transcript into view
	// once it lands.
	const handleTranscribe = useCallback(async () => {
		const before = useProjectStore.getState().document?.transcripts.length ?? 0;
		await requestTimelineTranscripts();
		if ((useProjectStore.getState().document?.transcripts.length ?? 0) > before) {
			setMode("edit");
			setFacet("transcript");
		}
	}, [requestTimelineTranscripts]);

	const handleBrowseProject = useCallback(async () => {
		try {
			const result = await window.electronAPI?.loadProjectFile();
			if (!result?.success || !result.project) return;
			const { projectId, legacy } = await importProjectFile(result.project, result.storedProjectId);
			await loadProject(projectId);
			toast.success(legacy ? "Legacy project migrated and loaded" : "Project opened");
		} catch (err) {
			toast.error("Could not load project", {
				description: err instanceof Error ? err.message : String(err),
			});
		}
	}, [loadProject]);

	// ponytail: transcript-pane → timeline skip ranges. The right pane's
	// contentEditable region converts user Backspace/Delete into a new
	// trimRange (NOT a destructive word removal — the source text stays
	// intact, the word is just hidden by the skip overlay). Mirrors
	// axcut's `queueAddTrimRange` / `queueRemoveTrimRange` callbacks in
	// apps/web/src/App.tsx. The serialised save + inside-the-chain doc
	// read is owned by `useSequentialTimelineOps` above.
	// transcript-pane → a cut, authored as a stretch of the RAW ruler (issue #560).
	//
	// The pane used to hand over the asset and clip the words belonged TO, which is how a
	// cut made on the voiceover lane came to be anchored on an audio fragment: it removed
	// nothing from playback or the export while the word turned red. A cut is a moment of
	// the programme, so the clips that carry it are resolved HERE, from the clips actually
	// under the span — `ventilateTimelineSpanToTrims`, the same primitive a zoom straddling
	// a boundary uses, so one gesture can become several rows and stay one pill.
	//
	// On `enqueueTimelineWrite`, not `applyTimelineOp`'s convenience or `tl.setTrimEntries`:
	// the latter reads `useProjectStore.getState().document` unqueued, so correcting a word
	// and immediately cutting the next one would let the word edit overwrite the cut. That
	// is exactly the failure this chain exists to prevent.
	const handleTrimTimelineSpan = useCallback(
		(startSec: number, endSec: number, reason: string) => {
			void enqueueTimelineWrite(async () => {
				const doc = useProjectStore.getState().document;
				if (!doc) return;
				const ranges = ventilateTimelineSpanToTrims(startSec, endSec, doc.timeline.clips);
				if (ranges.length === 0) {
					// No nearest-clip fallback. A span over a gap, or past the last clip, names
					// no film — cutting the closest thing instead would remove something the
					// user never pointed at.
					toast.error(te("errors.trimNoFilm"));
					return;
				}
				const rows = ranges.map((range) => {
					// No one-frame flash between this cut and one already on the same clip.
					const merged = mergeCloseCuts(
						{ startSec: range.sourceStartSec, endSec: range.sourceEndSec },
						doc.timeline.trimRanges.filter((t) =>
							trimAppliesToClip(t, { id: range.clipId, assetId: range.assetId }),
						),
						doc.assets.find((a) => a.id === range.assetId)?.video?.fps,
					);
					return {
						id: createId("trim"),
						assetId: range.assetId,
						clipId: range.clipId,
						...merged,
						reason,
						origin: "user" as const,
					};
				});
				await saveDocument(
					{
						...doc,
						timeline: { ...doc.timeline, trimRanges: [...doc.timeline.trimRanges, ...rows] },
					},
					{ history: true },
				);
			});
		},
		[enqueueTimelineWrite, saveDocument, te],
	);

	// Every row of the pill at once: a cut ventilated across a clip boundary is several
	// rows and one pill, and `dropTrimPillsByIds` resolves the rest of the group from any
	// member. Dropping half would leave the word still cut with nothing on screen to say so.
	const handleRemoveTrimRanges = useCallback(
		(trimIds: string[]) => {
			if (trimIds.length === 0) return;
			void enqueueTimelineWrite(async () => {
				const doc = useProjectStore.getState().document;
				if (!doc) return;
				const next = dropTrimPillsByIds(doc.timeline.trimRanges, doc.timeline.clips, trimIds);
				if (next.length === doc.timeline.trimRanges.length) return;
				await saveDocument(
					{ ...doc, timeline: { ...doc.timeline, trimRanges: next } },
					{ history: true },
				);
			});
		},
		[enqueueTimelineWrite, saveDocument],
	);

	// transcript-pane → the word's own text. Unlike Backspace (which writes a trimRange and
	// cuts the media), this writes only `transcript.words[].text`: the captions follow, the
	// film is untouched. Queued on the SAME chain as the trims so correcting a word and
	// cutting the next one cannot overwrite each other's save.
	const handleSetWordText = useCallback(
		(assetId: string, wordId: string, text: string) => {
			void enqueueTimelineWrite(async () => {
				// Read inside the chain: the previous save has resolved by now, so the store
				// holds the document this edit has to be applied to.
				const doc = useProjectStore.getState().document;
				if (!doc) return;
				// Correcting a transcribed word is a shipped feature; retyping an INSERTED one
				// resizes generated media and asks the save for a new file of it, which is the
				// same thing the gate above refuses. A release build must not do either.
				if (!insertionsEnabled() && isGeneratedAssetId(assetId)) return;
				try {
					await saveDocument(setDocumentWordText(doc, assetId, wordId, text), { history: true });
				} catch (err) {
					// The word or its transcript vanished under the edit (a regeneration landed
					// mid-typing). Nothing to retry — say so rather than dropping it silently.
					toast.error(te("errors.wordEditFailed"), {
						description: err instanceof Error ? err.message : String(err),
					});
				}
			});
		},
		[enqueueTimelineWrite, saveDocument, te],
	);

	// transcript-pane → a word nobody said. It takes the silence it is dropped into and no
	// audio at all, so unlike a cut it changes nothing about the film; today it reaches the
	// captions and stops there.
	const handleInsertWord = useCallback(
		(assetId: string, anchorWordId: string, side: InsertSide, text: string) => {
			if (!insertionsEnabled()) return;
			void enqueueTimelineWrite(async () => {
				const doc = useProjectStore.getState().document;
				if (!doc) return;
				try {
					await saveDocument(insertDocumentWord(doc, assetId, anchorWordId, side, text), {
						history: true,
					});
				} catch (err) {
					toast.error(te("errors.wordInsertFailed"), {
						description: err instanceof Error ? err.message : String(err),
					});
				}
			});
		},
		[enqueueTimelineWrite, saveDocument, te],
	);

	// Deleting inserted words. One save for the whole set, so a Backspace over several of
	// them is one Ctrl+Z, and the document layer refuses anything that was actually spoken.
	const handleRemoveWords = useCallback(
		(assetId: string, wordIds: string[]) => {
			void enqueueTimelineWrite(async () => {
				const doc = useProjectStore.getState().document;
				if (!doc || wordIds.length === 0) return;
				try {
					await saveDocument(removeDocumentWords(doc, assetId, wordIds), { history: true });
				} catch (err) {
					toast.error(te("errors.wordRemoveFailed"), {
						description: err instanceof Error ? err.message : String(err),
					});
				}
			});
		},
		[enqueueTimelineWrite, saveDocument, te],
	);

	const handleSelectProject = useCallback(
		async (id: string) => {
			try {
				await loadProject(id);
			} catch (err) {
				toast.error("Could not open project", {
					description: err instanceof Error ? err.message : String(err),
				});
			}
		},
		[loadProject],
	);

	// The dialog's starting point picks the tab the fresh project opens on:
	// "import" → Media (browse/drop assets), "screen-recording" → Rec (capture).
	const handleCreateProject = useCallback(
		async (title: string, startingPoint: StartingPoint) => {
			try {
				await createProject(title);
				setMode(startingPoint === "screen-recording" ? "rec" : "media");
			} catch (err) {
				toast.error("Could not create project", {
					description: err instanceof Error ? err.message : String(err),
				});
			}
		},
		[createProject],
	);

	// Recordings are kept unless the user opts in, and even then only the ones no other
	// project uses (`electron/ai-edition/project-recordings.ts`).
	const handleDeleteProject = useCallback(
		async (id: string, recordings: AiEditionRecordingsDisposal) => {
			try {
				const result = await nativeBridgeClient.aiEdition.delete(id, recordings);
				if (!result.success && result.trashFailed) return { trashFailed: true };
				if (!result.success) throw new Error(result.error ?? "Failed to delete project");
				setProjectSummaries((prev) => prev.filter((p) => p.id !== id));
				// Deleting the project that is open leaves the editor pointing at a file
				// that no longer exists — any save from there would recreate it.
				if (useProjectStore.getState().projectId === id) {
					useProjectStore.getState().clear();
				}
				toast.success("Project deleted");
			} catch (err) {
				toast.error("Could not delete project", {
					description: err instanceof Error ? err.message : String(err),
				});
			}
			return undefined;
		},
		[],
	);

	const handleSave = useCallback(async () => {
		const doc = useProjectStore.getState().document;
		if (!doc) return;
		if (await saveDocument(doc, { history: true })) toast.success("Project saved");
	}, [saveDocument]);

	// Native File menu (electron/main.ts) → v4 actions. The menu is shown via
	// Menu.setApplicationMenu and dispatches these IPC events; the old editor
	// listened to them, but the v4 shell replaced it, leaving the File items
	// dead. Wire them to the same handlers the top-bar buttons use so the
	// File/Edit/View menu bar works again (the View items still use Electron roles).
	// The v4 editor has no separate "Save As" location, so it maps to Save.
	//
	// Edit > Undo/Redo are here too, and not roles: on macOS the menu's Cmd+Z key
	// equivalent is matched by AppKit before the key event reaches the renderer, so
	// this subscription is the ONLY thing that makes Ctrl+Z work there. See
	// `electron/edit-menu.ts`.
	useEffect(() => {
		const api = window.electronAPI;
		if (!api) return;
		const unsubscribers = [
			api.onMenuNewProject?.(() => setNewProjectOpen(true)),
			api.onMenuLoadProject?.(() => setOpenProjectOpen(true)),
			api.onMenuSaveProject?.(() => void handleSave()),
			api.onMenuSaveProjectAs?.(() => void handleSave()),
			api.onMenuUndo?.(runUndo),
			api.onMenuRedo?.(runRedo),
		];
		return () => {
			for (const unsub of unsubscribers) unsub?.();
		};
	}, [handleSave, runUndo, runRedo]);

	const handleRenameProject = useCallback(
		async (title: string) => {
			const doc = useProjectStore.getState().document;
			if (!doc) return;
			if (title === doc.project.title) return;
			await saveDocument({ ...doc, project: { ...doc.project, title } }, { history: true });
		},
		[saveDocument],
	);

	const handleConfirmUnsaved = useCallback(
		(choice: UnsavedChoice) => {
			if (!unsavedPrompt) return;
			const { resolve } = unsavedPrompt;
			setUnsavedPrompt(null);
			// ponytail: resolve the action when the user picks save / discard.
			// The "continue with action" path is handled below in handleNewRecording /
			// the open-project branch. We resolve the promise once the work is done
			// (or cancelled).
			void (async () => {
				if (choice === "cancel") {
					resolve("cancel");
					return;
				}
				if (choice === "save") {
					const doc = useProjectStore.getState().document;
					// A failed save cancels the action that prompted this dialog. The store has
					// already said why -- which is what the bare `catch {}` here used to swallow,
					// leaving the window refusing to close with nothing on screen explaining it.
					if (doc && !(await saveDocument(doc, { history: true }))) {
						resolve("cancel");
						return;
					}
				}
				resolve(choice);
			})();
		},
		[saveDocument, unsavedPrompt],
	);

	const handleNewRecording = useCallback(async () => {
		const choice = await promptUnsaved("record");
		if (choice !== "cancel") {
			void window.electronAPI?.startNewRecording?.().catch((err) => {
				console.warn("[editor] failed to start a new recording:", err);
			});
		}
	}, [promptUnsaved]);

	const handleExport = useCallback(() => {
		if (hasAsset) {
			setExportOpen(true);
			return;
		}
		const activeVid =
			demoVideoClips.find(
				(c) => demoTimeSec >= c.startSec && demoTimeSec <= c.startSec + c.durationSec,
			) ??
			demoVideoClips.find((c) => c.id === selectedDemoVideoId) ??
			demoVideoClips[0];
		const style = STYLE_OPTIONS.find((s) => s.id === selectedStyleId);
		const flt = FILTER_OPTIONS.find((f) => f.id === selectedFilterId);
		const filterCss = [style?.cssFilter, flt?.canvasFilter]
			.filter((x) => x && x !== "none")
			.join(" ");
		const captionShown =
			manualTextOverlay ||
			demoOverlayClips.some(
				(o) =>
					o.kind === "Text" &&
					demoTimeSec >= o.startSec &&
					demoTimeSec <= o.startSec + o.durationSec,
			);
		void exportDemoCanvasFrame({
			sourceUrl: activeVid?.videoUrl ?? activeVid?.thumbnail ?? MOMO_ASSETS.knittedHero,
			isVideo: Boolean(activeVid?.videoUrl),
			videoTimeSec: activeVid ? Math.max(0, demoTimeSec - activeVid.startSec) : 0,
			filterCss,
			captionText: captionShown ? demoCaptionText : undefined,
			format: aspectFormat,
			qualityLabel: qualityTier,
			fileNameBase: (project?.title ?? "zhique-preview").replace(/\s+/g, "-"),
		}).then((ok) => {
			if (ok) {
				toast.success(`已按 ${aspectFormat} · ${qualityTier} 导出预览成片图`);
			} else {
				toast.info("请先导入本地视频或在桌面端打开工程后导出完整 MP4/GIF");
			}
		});
	}, [
		hasAsset,
		demoVideoClips,
		demoTimeSec,
		selectedDemoVideoId,
		selectedStyleId,
		selectedFilterId,
		manualTextOverlay,
		demoOverlayClips,
		demoCaptionText,
		aspectFormat,
		qualityTier,
		project?.title,
	]);

	const handleOpenSettings = useCallback(() => {
		openShortcutsConfig();
	}, [openShortcutsConfig]);

	// Voiceover recording (the one audio gesture that is not a file import). The
	// dialog owns the mic; the shell owns the transport and the placement.
	const [voiceoverFlow, setVoiceoverFlow] = useState<{ maxDurationSec: number } | null>(null);
	// The playhead as it was when RECORDING STARTED. Recording plays the video so
	// the user can narrate what they see, which means the live playhead has moved
	// on by the take's own length by the time the take ends — reading it then
	// placed every voiceover one full take-length to the right of where it was
	// spoken. Captured on the way in, used on the way out.
	const voiceoverStartSecRef = useRef(0);

	const openVoiceoverFlow = useCallback(() => {
		const doc = useProjectStore.getState().document;
		if (!doc) return;
		const total = doc.timeline.clips.reduce((max, c) => Math.max(max, c.timelineEndSec), 0);
		const playhead = useProjectStore.getState().currentTimeSec;
		voiceoverStartSecRef.current = playhead;
		// Recording stops itself at the end of the timeline: a take can never
		// outlive the video it was recorded over.
		setVoiceoverFlow({ maxDurationSec: Math.max(0.5, total - playhead) });
	}, []);

	// Silences the timeline's own audio tracks for the duration of a take — see
	// where it is passed to the preview.
	const [voiceoverRecording, setVoiceoverRecording] = useState(false);

	const handleVoiceoverRecordingStart = useCallback(async () => {
		// Re-capture: the user may have scrubbed between opening the dialog and
		// hitting Record, and playback starts from wherever the playhead is now.
		const doc = useProjectStore.getState().document;
		const playhead = useProjectStore.getState().currentTimeSec;
		voiceoverStartSecRef.current = playhead;
		if (doc) {
			const total = doc.timeline.clips.reduce((max, c) => Math.max(max, c.timelineEndSec), 0);
			setVoiceoverFlow({ maxDurationSec: Math.max(0.5, total - playhead) });
		}
		setVoiceoverRecording(true);
		if (!videoElement) throw new Error("The preview is not ready.");
		videoElement.playbackRate = 1;
		if (videoElement.paused) await videoElement.play();
	}, [videoElement]);

	const handleVoiceoverRecordingStop = useCallback(() => {
		setVoiceoverRecording(false);
		videoElement?.pause();
	}, [videoElement]);

	const handleVoiceoverReady = useCallback(
		async (assetId: string, durationSec: number) => {
			setVoiceoverFlow(null);
			const startSec = voiceoverStartSecRef.current;
			await tl.addAudioTrack(assetId, startSec, {
				kind: "voiceover",
				durationSec,
				spanSec: durationSec,
			});
		},
		[tl],
	);

	const pasteRegion = useCallback(async () => {
		const doc = useProjectStore.getState().document;
		if (!doc) return;
		const { pasteClipboard } = await import("@/lib/ai-edition/store/regionClipboard");
		const snapshot = pasteClipboard();
		if (!snapshot) return;
		if (snapshot.kind === "cameraFullscreen") {
			const { applyLayoutSpan } = await import("@/lib/ai-edition/document/layout");
			const time = useProjectStore.getState().currentTimeSec;
			const duration = (Number(snapshot.region.endMs) - Number(snapshot.region.startMs)) / 1000;
			await saveDocument(applyLayoutSpan(doc, time, time + duration, "camera-only"), {
				history: true,
			});
			return;
		}
		if (snapshot.kind === "layout") {
			const { isLayoutPreset } = await import("@/lib/layoutTypes");
			if (isLayoutPreset(snapshot.region.preset)) await tl.addLayoutChange(snapshot.region.preset);
			return;
		}

		// A copied trim is just a length: recreate one of that length at the
		// playhead, through the same call the toolbar's cut button uses (which
		// resolves the timeline span down to the carrying clip's source time).
		if (snapshot.kind === "trim") {
			await tl.addTrim(snapshot.region.durationSec);
			toast.success("Region pasted");
			return;
		}

		// Validate before building anything. The clipboard outlives the project, so
		// a track copied in one project and pasted in another would reference an
		// asset that only exists back where it came from — a pill that plays
		// nothing and exports nothing. Audio is the only kind carrying a reference
		// out of the document today; the next one belongs here too, rather than in
		// its own branch below.
		const referencedAssetId = (snapshot.region as { assetId?: unknown }).assetId;
		if (
			typeof referencedAssetId === "string" &&
			!doc.assets.some((a) => a.id === referencedAssetId)
		) {
			toast.error(te("regionClipboard.pasteAssetMissing"));
			return;
		}

		const { anchorRegionsWithDerivedMs } = await import("@/lib/ai-edition/timeline/timelineMap");
		const { createId } = await import("@/lib/ai-edition/document/ids");

		// Land it at the playhead, keeping the copied length.
		const timeMs = Math.round(useProjectStore.getState().currentTimeSec * 1000);
		const src = snapshot.region as { startMs: number; endMs: number };
		const prefix =
			snapshot.kind === "annotation"
				? "ann"
				: snapshot.kind === "shaderEffect"
					? "fxr"
					: snapshot.kind;

		// Audio re-ventilates through its own anchorer, which advances each
		// fragment's source offset — the generic one would copy the offset into
		// every fragment and restart the file at each cut.
		if (snapshot.kind === "audio") {
			const { placeAudioTrackInDocument } = await import("@/lib/ai-edition/document/audioTracks");
			const track = {
				...(snapshot.region as unknown as AxcutAudioTrack),
				id: createId("audio"),
				trackId: undefined,
				startMs: timeMs,
				endMs: timeMs + (Number(src.endMs) - Number(src.startMs)),
			};
			// Pasting onto an occupied lane queues behind what is there rather than doubling
			// the row — the same rule every other placement obeys (issue #560).
			const next = placeAudioTrackInDocument(doc, track, () => createId("audio"), "create");
			if (next === doc) return;
			await saveDocument(next, { history: true });
			toast.success("Region pasted");
			return;
		}
		const pasted = {
			...snapshot.region,
			id: createId(prefix),
			startMs: timeMs,
			endMs: timeMs + (Number(src.endMs) - Number(src.startMs)),
		};
		// Anchor to the clip(s) it covers, exactly like every add* does. Pasting
		// used to store a bare startMs/endMs, so the region survived until the
		// first clip reorder or trim and then drifted off its content — see
		// technical-documentation/architecture/timeline-model.md.
		const anchored = anchorRegionsWithDerivedMs(
			[pasted as unknown as { id: string; startMs: number; endMs: number }],
			doc.timeline.clips,
			() => createId(prefix),
		);

		if (snapshot.kind === "zoom") {
			await saveDocument(
				{
					...doc,
					zoomRanges: [...doc.zoomRanges, ...anchored] as typeof doc.zoomRanges,
				},
				{ history: true },
			);
		} else if (snapshot.kind === "annotation") {
			await saveDocument(
				{
					...doc,
					annotations: [...doc.annotations, ...anchored] as typeof doc.annotations,
				},
				{ history: true },
			);
		} else if (snapshot.kind === "shaderEffect") {
			// With its definition; refused onto another effect, as the agent's would be.
			const next = withPastedShaderEffect(
				doc,
				snapshot.definition,
				anchored as AxcutShaderEffectRange[],
				() => createId("fx"),
			);
			if (!next) {
				toast.error(te("regionClipboard.pasteEffectOverlap"));
				return;
			}
			await saveDocument(next, { history: true });
		} else {
			const key = "speedRegions";
			const legacy = (doc.legacyEditor as Record<string, unknown>) ?? {};
			const prev = (legacy[key] as unknown[]) ?? [];
			await saveDocument(
				{
					...doc,
					legacyEditor: { ...legacy, [key]: [...prev, ...anchored] },
				},
				{ history: true },
			);
		}
		toast.success("Region pasted");
		// `tl` belongs here now that the trim branch calls tl.addTrim: useTimeline
		// returns a fresh object each render, so memoizing on saveDocument alone
		// would paste through a callback holding a stale document.
	}, [saveDocument, tl, te]);

	// Copy the SELECTED pill. Reads the same arrays the lanes render, so what gets
	// copied is what the user is looking at — the old version dug into the raw
	// document with a ternary chain that mapped a trim to "zoom" and sent
	// cameraFullscreen down the speed branch, where neither could ever be found.
	const handleCopyRegion = useCallback(async () => {
		const sel = tl.selection;
		if (!sel) return;
		const { copyRegion } = await import("@/lib/ai-edition/store/regionClipboard");
		if (sel.kind === "layout") {
			const run = tl.layoutSegments.find((r) => r.ids.includes(sel.id));
			if (run) {
				copyRegion({ kind: "layout", region: { preset: run.member.preset } });
				setCopiedClipId(null);
			}
			return;
		}

		// A trim is stored in SOURCE time against a clip anchor, so there is no
		// row to clone — but there is nothing to clone either: what the user means
		// by copying a cut is its LENGTH. Paste then makes a fresh trim of that
		// length at the playhead, which is the same deal every other kind gets
		// (properties kept, position taken from the playhead).
		if (sel.kind === "trim") {
			const { coalescedTrimGroups } = await import("@/lib/ai-edition/timeline/trim-mapping");
			const group = coalescedTrimGroups(tl.trimRanges, tl.clips).find((g) =>
				g.ids.includes(sel.id),
			);
			if (!group) return;
			copyRegion({ kind: "trim", region: { durationSec: group.end - group.start } });
			setCopiedClipId(null);
			toast.success("Region copied");
			return;
		}

		// An audio track is stored as one fragment per clip it covers; the user
		// copied the PILL, so collapse it back before it goes on the clipboard.
		if (sel.kind === "audio") {
			const { collapseTracksToPills, trackGroupId } = await import(
				"@/lib/ai-edition/document/audioTracks"
			);
			const [pill] = collapseTracksToPills(
				tl.audioTracks.filter((t) => trackGroupId(t) === sel.id),
			);
			if (!pill) return;
			copyRegion({ kind: "audio", region: pill as unknown as Record<string, unknown> });
			setCopiedClipId(null);
			toast.success("Region copied");
			return;
		}

		// The pill on screen, not the fragment clicked: a region cut by a clip boundary is several.
		const { wholePillOf } = await import("@/lib/ai-edition/timeline/timelineMap");

		// An effect region goes with its definition (`RegionSnapshot`).
		if (sel.kind === "shaderEffect") {
			const region = wholePillOf(tl.shaderEffectRanges, sel.id);
			const definition = region && tl.shaderEffects.find((e) => e.id === region.effectId);
			if (!region || !definition) return;
			copyRegion({
				kind: "shaderEffect",
				region: region as unknown as Record<string, unknown>,
				definition,
			});
			setCopiedClipId(null);
			toast.success("Region copied");
			return;
		}
		const source =
			sel.kind === "zoom"
				? tl.zoomRegions
				: sel.kind === "annotation"
					? tl.annotationRegions
					: sel.kind === "speed"
						? tl.speedRegions
						: tl.cameraFullscreenRegions;
		const region = wholePillOf(
			source as Array<{ id: string; startMs: number; endMs: number }>,
			sel.id,
			{ annotations: sel.kind === "annotation" },
		);
		if (!region) return;
		copyRegion({ kind: sel.kind, region: region as unknown as Record<string, unknown> });
		// One clipboard wins at a time: a copied pill retires the copied clip.
		setCopiedClipId(null);
		toast.success("Region copied");
	}, [tl]);

	const handleDeleteActiveSelection = useCallback(() => {
		if (hasAsset) {
			if (tl.selection) {
				void tl.removeRegion(tl.selection.kind, tl.selection.id);
				toast.success("已删除选中标注或区域");
				return;
			}
			if (activeTrackType === "audio" && tl.selectedAudioTrackId) {
				void tl.removeAudioTrack(tl.selectedAudioTrackId);
				toast.success("已删除选中音轨");
				return;
			}
			const targetId = tl.clipSelection ?? clips[0]?.id;
			if (targetId && clips.length > 1) {
				void tl.removeClip(targetId);
				toast.success("已删除选中视频片段");
			}
			return;
		}
		if (activeTrackType === "overlay" && selectedDemoOverlayId) {
			pushDemoHistory();
			setDemoOverlayClips((prev) => prev.filter((o) => o.id !== selectedDemoOverlayId));
			setActiveTrackType("video");
			toast.success("已删除选中字幕/特效");
			return;
		}
		if (activeTrackType === "audio" && selectedDemoAudioId) {
			pushDemoHistory();
			setDemoAudioClips((prev) => prev.filter((a) => a.id !== selectedDemoAudioId));
			setActiveTrackType("video");
			toast.success("已删除选中音轨");
			return;
		}
		if (demoVideoClips.length <= 1) return;
		pushDemoHistory();
		setDemoVideoClips((prev) => {
			const remaining = prev.filter((c) => c.id !== selectedDemoVideoId);
			if (remaining[0]) setSelectedDemoVideoId(remaining[0].id);
			return remaining;
		});
		toast.success("已删除选中视频片段");
	}, [
		hasAsset,
		tl,
		activeTrackType,
		clips,
		selectedDemoOverlayId,
		selectedDemoAudioId,
		demoVideoClips.length,
		selectedDemoVideoId,
		pushDemoHistory,
	]);

	const handleAddZoomAtPlayhead = useCallback(() => {
		if (hasAsset) {
			void tl.addZoom(newRegionDurationSec());
			toast.success("已添加聚焦缩放区域");
			return;
		}
		pushDemoHistory();
		const id = `o-${Date.now()}`;
		const start = Math.max(0, Math.min(72, Number(demoTimeSecRef.current.toFixed(1))));
		setDemoOverlayClips((prev) => [
			...prev,
			{
				id,
				kind: "Effect",
				label: "聚焦缩放",
				startSec: start,
				durationSec: Math.min(8, 80 - start),
				effectKey: "blur",
			},
		]);
		setSelectedDemoOverlayId(id);
		setActiveTrackType("overlay");
		toast.success(`已在 ${start}s 插入聚焦缩放`);
	}, [hasAsset, tl, pushDemoHistory]);

	const handleAddTextAtPlayhead = useCallback(
		(customText?: string) => {
			const label = (customText ?? demoCaptionText).trim() || "文字标注";
			if (customText !== undefined) setDemoCaptionText(label);
			if (hasAsset) {
				void tl.addAnnotation(newRegionDurationSec());
				toast.success("已插入文字标注至时间轴");
				return;
			}
			pushDemoHistory();
			const id = `o-${Date.now()}`;
			const start = Math.max(0, Math.min(72, Number(demoTimeSecRef.current.toFixed(1))));
			setDemoOverlayClips((prev) => [
				...prev,
				{
					id,
					kind: "Text",
					label,
					startSec: start,
					durationSec: Math.min(10, 80 - start),
					effectKey: "text",
				},
			]);
			setSelectedDemoOverlayId(id);
			setActiveTrackType("overlay");
			setManualTextOverlay(true);
			toast.success(`已在 ${start}s 插入字幕标注`);
		},
		[hasAsset, tl, pushDemoHistory, demoCaptionText],
	);

	const handleSplitAtPlayhead = useCallback(() => {
		if (hasAsset) {
			const doc = useProjectStore.getState().document;
			if (!doc) return;
			let nextSplitDoc: AxcutDocument | null = null;
			let onSplitSaved: (() => void) | null = null;
			const playhead = useProjectStore.getState().currentTimeSec;
			if (activeTrackType === "audio" && tl.selectedAudioTrackId) {
				const targetPill = tl.audioTracks.find((a) => a.id === tl.selectedAudioTrackId);
				const playheadMs = Math.round(playhead * 1000);
				if (
					targetPill &&
					playheadMs > targetPill.startMs + 250 &&
					playheadMs < targetPill.endMs - 250
				) {
					const offsetDeltaMs = playheadMs - targetPill.startMs;
					const nextSecondId = createId("audio");
					const nextFirst = {
						...targetPill,
						endMs: playheadMs,
					};
					const nextSecond = {
						...targetPill,
						id: nextSecondId,
						trackId: nextSecondId,
						startMs: playheadMs,
						offsetMs: Math.max(0, (targetPill.offsetMs ?? 0) + offsetDeltaMs),
					};
					const remaining = doc.audioTracks.filter((t) => {
						const gid = t.trackId ?? t.id;
						return gid !== targetPill.id && t.id !== targetPill.id;
					});
					nextSplitDoc = { ...doc, audioTracks: [...remaining, nextFirst, nextSecond] };
					onSplitSaved = () => {
						tl.selectAudioTrack(nextSecond.id);
						toast.success("已在播放头位置分割音轨");
					};
				}
			}
			if (!nextSplitDoc) {
				const hit =
					doc.timeline.clips.find(
						(c) => playhead > c.timelineStartSec + 0.25 && playhead < c.timelineEndSec - 0.25,
					) ?? doc.timeline.clips.find((c) => c.id === tl.clipSelection);
				if (!hit) {
					toast.info("请将播放头移动至片段内部后再分割");
					return;
				}
				const hitDuration = hit.timelineEndSec - hit.timelineStartSec;
				if (hitDuration < 0.6) {
					toast.info("片段过短，无法继续分割");
					return;
				}
				const localOffset =
					playhead > hit.timelineStartSec + 0.25 && playhead < hit.timelineEndSec - 0.25
						? playhead - hit.timelineStartSec
						: hitDuration / 2;
				const splitSourceSec = hit.sourceStartSec + localOffset;
				const first: AxcutClip = {
					...hit,
					sourceEndSec: splitSourceSec,
					timelineEndSec: hit.timelineStartSec + localOffset,
				};
				const second: AxcutClip = {
					...hit,
					id: createId("clip"),
					sourceStartSec: splitSourceSec,
					timelineStartSec: hit.timelineStartSec + localOffset,
				};
				const idx = doc.timeline.clips.findIndex((c) => c.id === hit.id);
				const nextClips = [...doc.timeline.clips];
				nextClips.splice(idx, 1, first, second);
				nextSplitDoc = { ...doc, timeline: { ...doc.timeline, clips: nextClips } };
				onSplitSaved = () => {
					tl.selectClip(second.id);
					toast.success("已在播放头位置分割片段");
				};
			}
			void saveDocument(nextSplitDoc, { history: true }).then((saved) => {
				if (saved) onSplitSaved?.();
			});
			return;
		}
		const curSec = demoTimeSecRef.current;
		if (activeTrackType === "audio") {
			const targetAudio =
				demoAudioClips.find(
					(a) => curSec > a.startSec + 0.4 && curSec < a.startSec + a.durationSec - 0.4,
				) ?? demoAudioClips.find((a) => a.id === selectedDemoAudioId);
			if (!targetAudio || targetAudio.durationSec < 1.2) {
				toast.info("请选中长度大于 1.2s 的音频片段");
				return;
			}
			pushDemoHistory();
			const splitOffset =
				curSec > targetAudio.startSec + 0.4 &&
				curSec < targetAudio.startSec + targetAudio.durationSec - 0.4
					? Number((curSec - targetAudio.startSec).toFixed(2))
					: Number((targetAudio.durationSec / 2).toFixed(2));
			const first: MomoAudioClip = { ...targetAudio, durationSec: splitOffset };
			const second: MomoAudioClip = {
				...targetAudio,
				id: `a-${Date.now()}`,
				title: `${targetAudio.title} (B)`,
				startSec: Number((targetAudio.startSec + splitOffset + 0.1).toFixed(2)),
				durationSec: Math.max(
					0.5,
					Number((targetAudio.durationSec - splitOffset - 0.1).toFixed(2)),
				),
			};
			const idx = demoAudioClips.findIndex((a) => a.id === targetAudio.id);
			setDemoAudioClips((prev) => [...prev.slice(0, idx), first, second, ...prev.slice(idx + 1)]);
			setSelectedDemoAudioId(second.id);
			toast.success("已分割选中音频片段");
			return;
		}
		const target =
			demoVideoClips.find(
				(c) => curSec > c.startSec + 0.8 && curSec < c.startSec + c.durationSec - 0.8,
			) ?? demoVideoClips.find((c) => c.id === selectedDemoVideoId);
		if (!target || target.durationSec < 2.5) {
			toast.info("请选中长度大于 2.5s 的视频片段");
			return;
		}
		pushDemoHistory();
		const splitOffset =
			curSec > target.startSec + 0.8 && curSec < target.startSec + target.durationSec - 0.8
				? Number((curSec - target.startSec).toFixed(2))
				: Math.floor(target.durationSec / 2);
		const first: MomoVideoClip = { ...target, durationSec: splitOffset };
		const second: MomoVideoClip = {
			...target,
			id: `v-${Date.now()}`,
			title: `${target.title} (B)`,
			startSec: Number((target.startSec + splitOffset + 0.2).toFixed(2)),
			durationSec: Math.max(1.5, Number((target.durationSec - splitOffset - 0.2).toFixed(2))),
		};
		const idx = demoVideoClips.findIndex((c) => c.id === target.id);
		setDemoVideoClips((prev) => [...prev.slice(0, idx), first, second, ...prev.slice(idx + 1)]);
		setSelectedDemoVideoId(second.id);
		toast.success("已分割选中视频片段");
	}, [
		hasAsset,
		activeTrackType,
		tl,
		saveDocument,
		demoAudioClips,
		selectedDemoAudioId,
		demoVideoClips,
		selectedDemoVideoId,
		pushDemoHistory,
	]);

	useEffect(() => {
		const el = demoAudioRef.current;
		if (!el || hasAsset) return;
		const activeAudio = demoAudioClips.find(
			(a) => a.audioUrl && demoTimeSec >= a.startSec && demoTimeSec <= a.startSec + a.durationSec,
		);
		if (!activeAudio?.audioUrl || !demoPlaying) {
			if (!el.paused) el.pause();
			return;
		}
		if (el.src !== activeAudio.audioUrl) {
			el.src = activeAudio.audioUrl;
		}
		const localSec = Math.max(0, demoTimeSec - activeAudio.startSec);
		if (Math.abs(el.currentTime - localSec) > 0.45) {
			try {
				el.currentTime = localSec;
			} catch {
				// ignore media not ready
			}
		}
		if (el.paused) {
			void el.play().catch(() => {
				// ignore autoplay restriction
			});
		}
	}, [hasAsset, demoPlaying, demoTimeSec, demoAudioClips]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
			if (e.target instanceof HTMLElement && e.target.isContentEditable) return;
			// A modal owns the screen. Its own controls are buttons, not text fields, so the two
			// guards above let every editor shortcut through underneath it: Delete destroyed the
			// selected region behind the backdrop, Ctrl+O stacked a second `aria-modal` dialog on
			// top, and `?` stacked the shortcuts dialog. One question about the screen, not one
			// flag per dialog — the flag version knew only about the two dialogs whose open state
			// happened to live in a context, so Z/T/C kept adding regions under Export (#434).
			if (isModalOpen()) return;
			const ctrl = e.ctrlKey || e.metaKey;
			if (ctrl && e.key.toLowerCase() === "b") {
				e.preventDefault();
				const sec = Math.round(
					hasProject ? useProjectStore.getState().currentTimeSec : demoTimeSecRef.current,
				);
				setBookmarkedTimes((prev) =>
					prev.includes(sec) ? prev.filter((x) => x !== sec) : [...prev, sec],
				);
				toast.success(`已标记时间点 ${sec}s`);
				return;
			}
			if (ctrl && e.key === "s") {
				e.preventDefault();
				void handleSave();
				return;
			}
			if (ctrl && e.key === "n") {
				e.preventDefault();
				void (async () => {
					const choice = await promptUnsaved("new");
					if (choice === "cancel") return;
					if (choice === "save") {
						const doc = useProjectStore.getState().document;
						// Stay put if the save did not land -- the store has already said why.
						if (doc && !(await saveDocument(doc, { history: true }))) return;
					}
					setNewProjectOpen(true);
				})();
				return;
			}
			if (ctrl && e.key === "o") {
				e.preventDefault();
				void (async () => {
					const choice = await promptUnsaved("open");
					if (choice === "cancel") return;
					if (choice === "save") {
						const doc = useProjectStore.getState().document;
						// Stay put if the save did not land -- the store has already said why.
						if (doc && !(await saveDocument(doc, { history: true }))) return;
					}
					setOpenProjectOpen(true);
				})();
				return;
			}
			if (!hasProject) {
				if (e.key === "?" || (e.shiftKey && e.key === "/")) {
					e.preventDefault();
					openShortcutsConfig();
					return;
				}
				if (ctrl && e.key.toLowerCase() === "z") {
					e.preventDefault();
					if (e.shiftKey) runDemoRedo();
					else runDemoUndo();
					return;
				}
				if (ctrl && e.key.toLowerCase() === "y") {
					e.preventDefault();
					runDemoRedo();
					return;
				}
				if (e.key === " ") {
					e.preventDefault();
					setDemoPlaying((p) => !p);
					return;
				}
				if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
					e.preventDefault();
					const delta = e.key === "ArrowLeft" ? -1 : 1;
					setDemoTimeSec((t) => Math.max(0, Math.min(80, Number((t + delta).toFixed(2)))));
					return;
				}
				if (e.key === "Delete" || e.key === "Backspace") {
					e.preventDefault();
					handleDeleteActiveSelection();
					return;
				}
				if (!ctrl && e.key.toLowerCase() === "s") {
					e.preventDefault();
					handleSplitAtPlayhead();
					return;
				}
				if (!ctrl && e.key.toLowerCase() === "z") {
					e.preventDefault();
					handleAddZoomAtPlayhead();
					return;
				}
				if (!ctrl && e.key.toLowerCase() === "t") {
					e.preventDefault();
					handleAddTextAtPlayhead();
					return;
				}
				return;
			}
			if (ctrl && (e.key === "z" || e.key.toLowerCase() === "y")) return;
			if (e.key === "?" || (e.shiftKey && e.key === "/")) {
				e.preventDefault();
				openShortcutsConfig();
				return;
			}

			const deleteSelection = () => {
				// F2.7 — a shift-click multi-selection deletes as one batch (one
				// undo snapshot); a single selection keeps the original path.
				if (tl.multiSelection.length > 1) {
					void tl.removeRegions(tl.multiSelection);
					return;
				}
				if (tl.selection) {
					void tl.removeRegion(tl.selection.kind, tl.selection.id);
					return;
				}
				// An audio track is selected through its OWN channel, not `selection`
				// (the two are mutually exclusive — see addAudioTrack), so it needs its
				// own branch here or Delete does nothing on the one lane that looks
				// exactly like every other.
				if (tl.selectedAudioTrackId) {
					void tl.removeAudioTrack(tl.selectedAudioTrackId);
				}
			};

			// F2.9 — configurable actions read the user's saved bindings instead
			// of hardcoded keys, so rebinding in the shortcuts dialog actually
			// changes runtime behavior.
			if (matchesShortcut(e, shortcuts.copySelected, isMac)) {
				// A pill and a clip can no longer both be selected (see selectRegion /
				// selectClip), so this reads the one the user actually picked instead
				// of preferring clips whatever was clicked last.
				if (tl.selection) {
					e.preventDefault();
					void handleCopyRegion();
					return;
				}
				if (tl.clipSelection) {
					e.preventDefault();
					setCopiedClipId(tl.clipSelection);
					// A copied clip retires the copied pill — see clearRegionClipboard.
					void import("@/lib/ai-edition/store/regionClipboard").then((m) =>
						m.clearRegionClipboard(),
					);
					return;
				}
			}
			if (ctrl && e.key.toLowerCase() === "x") {
				// F2.8 — cut: remember the region in the clipboard, then remove it.
				// Trims included now that copying one means copying its length.
				if (tl.selection) {
					e.preventDefault();
					const cut = tl.selection;
					void handleCopyRegion().then(() => tl.removeRegion(cut.kind, cut.id));
					return;
				}
			}
			if (matchesShortcut(e, shortcuts.paste, isMac)) {
				e.preventDefault();
				// Paste what was COPIED. It used to fall back to `tl.clipSelection`,
				// so a clip merely being selected hijacked the paste — and since
				// `copiedClipId` was never cleared, one Ctrl+C on a clip turned every
				// later Ctrl+V into a clip duplication for the rest of the session,
				// whatever the user copied afterwards.
				if (copiedClipId) {
					void tl.duplicateClip(copiedClipId);
					return;
				}
				void pasteRegion();
				return;
			}
			if (matchesShortcut(e, shortcuts.playPause, isMac)) {
				e.preventDefault();
				togglePlay();
				return;
			}
			if (matchesShortcut(e, shortcuts.deleteSelected, isMac)) {
				e.preventDefault();
				deleteSelection();
				return;
			}
			if (e.key === "Delete" || e.key === "Backspace") {
				e.preventDefault();
				deleteSelection();
				return;
			}
			// Same size on screen as the toolbar buttons produce — these shortcuts are
			// what the empty lanes advertise ("Press Z to add zoom"), so they are the
			// way most regions get created. Left on the flat default they came out
			// under two pixels on a 30-minute recording, hidden behind the playhead
			// they were created at. See timeline/newRegionDuration.
			if (matchesShortcut(e, shortcuts.addZoom, isMac)) {
				e.preventDefault();
				void tl.addZoom(newRegionDurationSec());
				return;
			}
			if (matchesShortcut(e, shortcuts.addTrim, isMac)) {
				e.preventDefault();
				void tl.addTrim(newRegionDurationSec());
				return;
			}
			if (matchesShortcut(e, shortcuts.addAnnotation, isMac)) {
				e.preventDefault();
				void tl.addAnnotation(newRegionDurationSec());
				return;
			}
			// Unlike its neighbours this opens a file picker rather than dropping a region at
			// the playhead — there is nothing to size, so it takes no duration (issue #350).
			if (matchesShortcut(e, shortcuts.addAudio, isMac)) {
				e.preventDefault();
				void tl.addAudio();
				return;
			}
			if (matchesShortcut(e, shortcuts.addVoiceover, isMac)) {
				e.preventDefault();
				openVoiceoverFlow();
				return;
			}
			if (matchesShortcut(e, shortcuts.addSpeed, isMac)) {
				e.preventDefault();
				void tl.addSpeed(newRegionDurationSec());
				return;
			}
			if (matchesShortcut(e, shortcuts.addCameraFullscreen, isMac)) {
				e.preventDefault();
				window.dispatchEvent(new Event("openscreen:change-layout"));
				return;
			}

			// Fixed (non-configurable) shortcuts advertised in the shortcuts dialog.
			if (e.key === "Tab") {
				const annotations = tl.annotationRegions.toSorted((a, b) => a.startMs - b.startMs);
				if (annotations.length > 0) {
					e.preventDefault();
					const direction = e.shiftKey ? -1 : 1;
					const currentId = tl.selection?.kind === "annotation" ? tl.selection.id : null;
					const currentIndex = currentId ? annotations.findIndex((a) => a.id === currentId) : -1;
					const nextIndex =
						currentIndex === -1
							? direction === 1
								? 0
								: annotations.length - 1
							: (currentIndex + direction + annotations.length) % annotations.length;
					tl.selectRegion("annotation", annotations[nextIndex].id);
				}
				return;
			}
			if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
				e.preventDefault();
				const frameStepSec = 1 / 60;
				const direction = e.key === "ArrowLeft" ? -1 : 1;
				const playhead = useProjectStore.getState().currentTimeSec;
				handleSeek(Math.max(0, playhead + direction * frameStepSec));
				return;
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [
		hasProject,
		handleCopyRegion,
		handleSave,
		pasteRegion,
		tl,
		promptUnsaved,
		saveDocument,
		copiedClipId,
		openShortcutsConfig,
		shortcuts,
		isMac,
		togglePlay,
		handleSeek,
		openVoiceoverFlow,
		runDemoUndo,
		runDemoRedo,
		handleDeleteActiveSelection,
		handleSplitAtPlayhead,
		handleAddZoomAtPlayhead,
		handleAddTextAtPlayhead,
	]);

	const showTimeline = mode !== "rec";
	const timelineRow = mode === "media" ? "188px" : `${timelineHeightPx}px`;

	const startTimelineResize = useCallback(
		(e: React.PointerEvent) => {
			e.preventDefault();
			const startY = e.clientY;
			const startBase = timelineBaseHeightPx;
			const startRendered = timelineHeightPx;
			let latestBase = startBase;
			const move = (ev: PointerEvent) => {
				const renderedTarget = Math.min(
					MAX_TIMELINE_HEIGHT_PX,
					Math.max(MIN_TIMELINE_HEIGHT_PX, startRendered - (ev.clientY - startY)),
				);
				latestBase = Math.min(
					MAX_TIMELINE_HEIGHT_PX,
					Math.max(MIN_TIMELINE_HEIGHT_PX, startBase + (renderedTarget - startRendered)),
				);
				setTimelineBaseHeightPx(latestBase);
			};
			const up = () => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				localStorage.setItem("os-editor-timeline-height", String(latestBase));
			};
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
		},
		[timelineBaseHeightPx, timelineHeightPx],
	);

	// Demo playback rAF loop when no real video asset is mounted
	useEffect(() => {
		if (hasAsset || !demoPlaying) return;
		let last: number | null = null;
		let raf = 0;
		const endSec = Math.max(10, ...demoVideoClips.map((c) => c.startSec + c.durationSec));
		const step = (now: number) => {
			if (last === null) last = now;
			const dt = (now - last) / 1000;
			last = now;
			setDemoTimeSec((prev) => {
				const next = prev + dt;
				return next >= endSec ? 0 : next;
			});
			raf = window.requestAnimationFrame(step);
		};
		raf = window.requestAnimationFrame(step);
		return () => window.cancelAnimationFrame(raf);
	}, [hasAsset, demoPlaying, demoVideoClips]);

	const handleImportVideoPicker = useCallback(async () => {
		const picker = window.electronAPI?.openVideoFilePicker;
		if (!picker) {
			webVideoInputRef.current?.click();
			return;
		}
		const result = await picker();
		if (!result || result.canceled) return;
		if (!result.success || !result.path) {
			toast.error("导入视频失败", {
				description: result.message || "无法读取所选视频文件",
			});
			return;
		}
		try {
			let pid = useProjectStore.getState().projectId;
			if (!pid) {
				const doc = await createProject(`Project ${new Date().toLocaleString()}`);
				pid = doc.project.id;
			}
			const label = result.name || result.path.split(/[\\/]/).pop() || "Recording";
			await addAsset(result.path, label);
			setMode("edit");
			toast.success(`已导入媒体：${label}`);
		} catch (err) {
			toast.error("导入视频失败", {
				description: err instanceof Error ? err.message : String(err),
			});
		}
	}, [addAsset, createProject]);

	const importBrowserVideoFile = useCallback(
		async (file: File) => {
			const probed = await probeBrowserMediaFile(file, "video");
			pushDemoHistory();
			const lastEnd = demoVideoClips.reduce((m, c) => Math.max(m, c.startSec + c.durationSec), 0);
			const nextStart = lastEnd > 0 ? Math.min(lastEnd + 0.5, 72) : 0;
			const clipId = `v-${Date.now()}`;
			const nextClip: MomoVideoClip = {
				id: clipId,
				title: probed.title,
				startSec: Number(nextStart.toFixed(1)),
				durationSec: Math.min(Math.max(2, probed.durationSec), 40),
				thumbnail: probed.thumbnail,
				videoUrl: probed.url,
				styleId: selectedStyleId,
				script: "",
			};
			setDemoVideoClips((prev) => [...prev, nextClip]);
			setSelectedDemoVideoId(clipId);
			setActiveTrackType("video");
			setDemoTimeSec(nextClip.startSec);
			setMode("edit");
			toast.success(`已导入视频片段：${probed.title}（${probed.durationSec}s）`);
		},
		[demoVideoClips, pushDemoHistory, selectedStyleId],
	);

	const handleBrowserVideoSelected = useCallback(
		async (e: React.ChangeEvent<HTMLInputElement>) => {
			const file = e.target.files?.[0];
			e.target.value = "";
			if (!file) return;
			await importBrowserVideoFile(file);
		},
		[importBrowserVideoFile],
	);

	const handleBrowserAudioSelected = useCallback(
		async (e: React.ChangeEvent<HTMLInputElement>) => {
			const file = e.target.files?.[0];
			e.target.value = "";
			if (!file) return;
			const probed = await probeBrowserMediaFile(file, "audio");
			pushDemoHistory();
			const startAt = Math.min(76, Math.max(0, Number(demoTimeSec.toFixed(1))));
			const audioId = `a-${Date.now()}`;
			setDemoAudioClips((prev) => [
				...prev,
				{
					id: audioId,
					title: probed.title,
					startSec: startAt,
					durationSec: Math.min(Math.max(2, probed.durationSec), 80 - startAt),
					waveSeed: prev.length + 1,
					audioUrl: probed.url,
				},
			]);
			setSelectedDemoAudioId(audioId);
			setActiveTrackType("audio");
			toast.success(`已导入音频轨：${probed.title}`);
		},
		[demoTimeSec, pushDemoHistory],
	);

	const [filmstripFrames, setFilmstripFrames] = useState<Record<string, string[]>>({});
	const filmstripInFlightRef = useRef<Set<string>>(new Set());

	useEffect(() => {
		if (!hasAsset || clips.length === 0 || videoSources.length === 0) return;
		let cancelled = false;

		const run = async () => {
			for (const c of clips) {
				if (cancelled) break;
				const endSec =
					c.sourceEndSec ?? c.sourceStartSec + Math.max(0.5, c.timelineEndSec - c.timelineStartSec);
				const cacheKey = `${c.id}:${c.assetId}:${c.sourceStartSec.toFixed(1)}:${endSec.toFixed(1)}`;
				if (filmstripFrames[cacheKey] || filmstripInFlightRef.current.has(cacheKey)) continue;
				const src = videoSources.find((v) => v.id === c.assetId)?.src ?? videoSources[0]?.src;
				if (!src) continue;
				filmstripInFlightRef.current.add(cacheKey);
				const frames = await extractVideoFilmstripFrames(src, c.sourceStartSec, endSec, 4);
				filmstripInFlightRef.current.delete(cacheKey);
				if (!cancelled && frames.length > 0) {
					setFilmstripFrames((prev) => ({ ...prev, [cacheKey]: frames }));
				}
			}
		};

		void run();
		return () => {
			cancelled = true;
		};
	}, [hasAsset, clips, videoSources, filmstripFrames]);

	// Map real Openscreen project data into MOMO timeline tracks when an asset is loaded
	const mappedRealVideoClips: MomoVideoClip[] = useMemo(
		() =>
			clips.map((c, idx) => {
				const endSec =
					c.sourceEndSec ?? c.sourceStartSec + Math.max(0.5, c.timelineEndSec - c.timelineStartSec);
				const cacheKey = `${c.id}:${c.assetId}:${c.sourceStartSec.toFixed(1)}:${endSec.toFixed(1)}`;
				const frames = filmstripFrames[cacheKey];
				return {
					id: c.id,
					title: `片段 ${idx + 1}`,
					startSec: c.timelineStartSec,
					durationSec: Math.max(0.5, c.timelineEndSec - c.timelineStartSec),
					thumbnail: frames?.[0] ?? "",
					thumbnails: frames,
					styleId: selectedStyleId,
					script: "",
				};
			}),
		[clips, filmstripFrames, selectedStyleId],
	);

	const mappedRealAudioClips: MomoAudioClip[] = useMemo(
		() =>
			tl.audioTracks.map((a, idx) => ({
				id: a.id,
				title: `音轨 ${idx + 1}`,
				startSec: a.startMs / 1000,
				durationSec: Math.max(0.5, (a.endMs - a.startMs) / 1000),
				waveSeed: idx + 1,
			})),
		[tl.audioTracks],
	);

	const mappedRealOverlayClips: MomoOverlayClip[] = useMemo(() => {
		const zooms: MomoOverlayClip[] = tl.zoomRegions.map((z, idx) => ({
			id: z.id,
			kind: "Effect" as const,
			label: `聚焦缩放 #${idx + 1}`,
			startSec: z.startMs / 1000,
			durationSec: Math.max(0.5, (z.endMs - z.startMs) / 1000),
			effectKey: "blur" as const,
		}));
		const anns: MomoOverlayClip[] = tl.annotationRegions.map((a) => ({
			id: a.id,
			kind: "Text" as const,
			label: (a.textContent ?? a.content)?.trim() || "文字标注",
			startSec: a.startMs / 1000,
			durationSec: Math.max(0.5, (a.endMs - a.startMs) / 1000),
			effectKey: "text" as const,
		}));
		return [...anns, ...zooms];
	}, [tl.zoomRegions, tl.annotationRegions]);

	const activeDemoTime = hasAsset ? storeCurrentTimeSec : demoTimeSec;
	const activeVideoList = hasAsset ? mappedRealVideoClips : demoVideoClips;
	const activeAudioList = hasAsset ? mappedRealAudioClips : demoAudioClips;
	const activeOverlayList = hasAsset ? mappedRealOverlayClips : demoOverlayClips;
	const activeFormat: AspectFormat = hasAsset
		? ((["9:16", "3:4", "1:1", "4:3", "16:9"].includes(editorSettings.aspectRatio)
				? editorSettings.aspectRatio
				: "4:3") as AspectFormat)
		: aspectFormat;

	const timelineMaxSec = useMemo(() => {
		if (!hasAsset) return 80;
		const maxClip = activeVideoList.reduce((m, c) => Math.max(m, c.startSec + c.durationSec), 0);
		return Math.max(10, Math.ceil(maxClip * 1.15));
	}, [hasAsset, activeVideoList]);

	const activeDemoClip = useMemo(() => {
		const found =
			demoVideoClips.find(
				(c) => demoTimeSec >= c.startSec && demoTimeSec <= c.startSec + c.durationSec,
			) ??
			demoVideoClips.find((c) => c.id === selectedDemoVideoId) ??
			demoVideoClips[0];
		const local = Math.max(0, Math.min(found.durationSec, demoTimeSec - found.startSec));
		return {
			clip: found,
			progress: found.durationSec > 0 ? local / found.durationSec : 0,
		};
	}, [demoVideoClips, demoTimeSec, selectedDemoVideoId]);

	const activeDemoOverlay = useMemo(
		() =>
			demoOverlayClips.find(
				(o) => demoTimeSec >= o.startSec && demoTimeSec <= o.startSec + o.durationSec,
			),
		[demoOverlayClips, demoTimeSec],
	);

	const sidebarSection: RailSection =
		mode === "media" ? "media" : mode === "rec" ? "record" : chatOpen ? "ai" : "projects";

	const handleSidebarSelect = useCallback(
		(section: RailSection) => {
			if (section === "home") {
				setOpenProjectOpen(true);
				return;
			}
			if (section === "projects") {
				handleModeChange("edit");
				useChatPromptBus.getState().consume();
				setPromptMode("video");
				setChatOpen(false);
				return;
			}
			if (section === "media") {
				handleModeChange("media");
				return;
			}
			if (section === "record") {
				handleModeChange("rec");
				return;
			}
			if (section === "ai") {
				if (mode !== "edit") handleModeChange("edit");
				setChatOpen((v) => {
					const next = !v;
					if (!next) {
						useChatPromptBus.getState().consume();
						setPromptMode("video");
					}
					return next;
				});
				return;
			}
			if (section === "settings") {
				openDialog("providers");
				return;
			}
			if (section === "help") {
				handleOpenSettings();
			}
		},
		[handleModeChange, mode, openDialog, handleOpenSettings],
	);

	const transcriptProps = {
		clips,
		audioTracks: document?.audioTracks ?? [],
		transcripts: document?.transcripts ?? [],
		assets: document?.assets ?? [],
		trimRanges: document?.timeline?.trimRanges ?? [],
		busyAssetIds,
		transcriptions,
		busyView: timelineBusyView,
		onSeek: handleSeek,
		onTrimTimelineSpan: handleTrimTimelineSpan,
		onRemoveTrimRanges: handleRemoveTrimRanges,
		onSetWordText: handleSetWordText,
		onInsertWord: handleInsertWord,
		onRemoveWords: handleRemoveWords,
		onTranscribe: handleTranscribe,
		canTranscribe: hasAsset,
		isTranscribing: transcriptGate.state === "pending",
		blocked:
			transcriptGate.state === "blocked" && transcriptGate.reason
				? { reason: transcriptGate.reason, message: transcriptGate.message }
				: undefined,
	};

	return (
		<MotionConfig reducedMotion="user">
			<div
				className="h-screen w-screen overflow-hidden bg-black text-[#ECEFF2] grid grid-cols-[68px_minmax(0,1fr)] pr-3.5 pb-3.5 pt-1"
				style={{ gridTemplateRows: `58px 1fr ${showTimeline ? timelineRow : "0px"}` }}
			>
				<NativePlaybackSync
					visibleClips={visibleClips}
					clips={clips}
					playUneditedTimeline={voiceoverRecording}
				/>

				{/* Far-Left Slim 68px MOMO Rail */}
				<div className="col-start-1 row-span-full h-full">
					<MomoSidebar
						activeSection={sidebarSection}
						onSelectSection={handleSidebarSelect}
						onOpenAccount={() => {
							void import("@/lib/commercial/userAuth").then(({ useUserAuthStore }) => {
								useUserAuthStore.getState().setAuthModalOpen(true);
							});
						}}
						onOpenLicense={() => {
							void import("@/lib/commercial/license").then(({ useCommercialStore }) => {
								useCommercialStore.getState().setActivateModalOpen(true);
							});
						}}
					/>
				</div>

				{/* Top Bar */}
				<div className="col-start-2 row-start-1 min-w-0 flex flex-col justify-center">
					<MomoTopBar
						projectName={project?.title ?? "First Project"}
						projects={projectSummaries}
						activeProjectId={projectId}
						onSelectProject={(id) => void handleSelectProject(id)}
						onNewProject={() => setNewProjectOpen(true)}
						onOpenProjectModal={() => setOpenProjectOpen(true)}
						onSaveProject={() => {
							if (hasProject) void handleSave();
							else toast.success("工作台当前草稿状态已自动暂存");
						}}
						onRenameProject={(name) => {
							if (hasProject) void handleRenameProject(name);
							else toast.info("创建本地工程后将持久化重命名工程文件");
						}}
						onBackHome={() => setOpenProjectOpen(true)}
						activeTool={activeTool}
						onSelectTool={setActiveTool}
						textOverlayVisible={manualTextOverlay}
						onToggleTextOverlay={() => {
							setManualTextOverlay((v) => !v);
							toast.info(manualTextOverlay ? "已隐藏文字标注预览" : "已显示文字标注预览");
						}}
						textCaption={demoCaptionText}
						onChangeTextCaption={(val) => {
							setDemoCaptionText(val);
							setDemoOverlayClips((prev) =>
								prev.map((o) => (o.kind === "Text" ? { ...o, label: val || "文字标注" } : o)),
							);
						}}
						onAddTextOverlay={() => handleAddTextAtPlayhead()}
						onAddZoomRegion={handleAddZoomAtPlayhead}
						onSplitAtPlayhead={handleSplitAtPlayhead}
						onToggleInspector={() => setInspectorOpen((v) => !v)}
						onOpenInspectorFacet={(nextFacet) => {
							setFacet(nextFacet);
							setInspectorOpen(true);
						}}
						inspectorOpen={inspectorOpen}
						bookmarkedTimes={bookmarkedTimes}
						currentTime={activeDemoTime}
						onToggleBookmark={() => {
							const sec = Math.round(activeDemoTime);
							setBookmarkedTimes((prev) =>
								prev.includes(sec) ? prev.filter((x) => x !== sec) : [...prev, sec],
							);
							toast.success(`已标记时间点 ${sec}s`);
						}}
						chatOpen={chatOpen}
						onToggleChat={() => {
							setChatOpen((v) => {
								const next = !v;
								if (!next) {
									useChatPromptBus.getState().consume();
									setPromptMode("video");
								}
								return next;
							});
						}}
						toggleChatAriaLabel={te("topbar.toggleChatPanel")}
						onOpenExport={handleExport}
						onOpenProviders={() => openDialog("providers")}
						onOpenShortcuts={handleOpenSettings}
						onNotify={(msg) => toast.info(msg)}
					/>
				</div>

				{/* Upper 3-Column MOMO Studio Row */}
				<div className="col-start-2 row-start-2 h-0 min-h-full min-w-0 flex gap-3.5 overflow-hidden pb-3.5 relative">
					{mode === "edit" ? (
						<>
							<MomoStylePanel
								collapsed={stylePanelCollapsed}
								onToggleCollapse={() => {
									setStylePanelCollapsed((prev) => {
										const next = !prev;
										try {
											globalThis.localStorage?.setItem?.(
												"zhique.stylePanelCollapsed.v1",
												String(next),
											);
										} catch {
											// ignore storage write errors
										}
										return next;
									});
								}}
								selectedStyleId={selectedStyleId}
								onSelectStyle={(id) => {
									setSelectedStyleId(id);
									const style = STYLE_OPTIONS.find((s) => s.id === id);
									if (style && hasProject) {
										void updateEditorSettings({
											padding: style.padding,
											borderRadius: style.borderRadius,
											shadowIntensity: style.shadowIntensity,
										});
									}
								}}
								selectedFilterId={selectedFilterId}
								onSelectFilter={(id) => {
									setSelectedFilterId(id);
									const flt = FILTER_OPTIONS.find((f) => f.id === id);
									if (flt && hasProject && flt.backgroundBlur !== undefined) {
										void updateEditorSettings({ backgroundBlur: flt.backgroundBlur });
									}
								}}
								previewThumbnail={
									hasAsset ? mappedRealVideoClips[0]?.thumbnail || undefined : undefined
								}
								wallpaper={hasProject ? editorSettings.wallpaper : customCoverWallpaper}
								onChangeWallpaper={(next) => {
									setCustomCoverWallpaper(next);
									try {
										globalThis.localStorage?.setItem?.("zhique.customCoverWallpaper.v1", next);
									} catch {
										// ignore storage write errors
									}
									if (hasProject) {
										void updateEditorSettings({ wallpaper: next });
									}
								}}
								onApplyTemplate={(tpl) => {
									setCustomCoverWallpaper(tpl.appearance.wallpaper);
									if (hasProject) {
										void updateEditorSettings({
											wallpaper: tpl.appearance.wallpaper,
											padding: tpl.appearance.padding,
											borderRadius: tpl.appearance.borderRadius,
											shadowIntensity: tpl.appearance.shadowIntensity,
											backgroundBlur: tpl.appearance.backgroundBlur,
											frame: tpl.appearance.frame,
											frameTheme: tpl.appearance.frameTheme,
										});
									}
									toast.success(`已应用内置模板：${tpl.nameZh}`);
								}}
								onApplyGuofengEffect={(effectId, label) => {
									if (!document) {
										toast.info(`已选择国风效果「${label}」（导入视频或打开工程后生效）`);
										return;
									}
									const endMs = Math.max(
										5000,
										document.timeline.clips.reduce(
											(max, c) => Math.max(max, Math.round(c.timelineEndSec * 1000)),
											0,
										),
									);
									const nextDoc = withGuofengEffect(document, effectId, { startMs: 0, endMs });
									void saveDocument(nextDoc, { history: true }).then((ok) => {
										if (ok) toast.success(`已启用国风效果：${label}`);
									});
								}}
								onAddSeal={() => {
									if (!document) {
										toast.info("已选择「朱文印章」（导入视频或打开工程后生效）");
										return;
									}
									const endMs = Math.max(
										5000,
										document.timeline.clips.reduce(
											(max, c) => Math.max(max, Math.round(c.timelineEndSec * 1000)),
											0,
										),
									);
									const seal = createSealAnnotation({
										text: "纸雀印",
										style: "zhuwen",
										position: "bottom-right",
										size: "md",
										startMs: 0,
										endMs,
									});
									const nextDoc = {
										...document,
										annotations: [
											...document.annotations.filter((a) => !a.id.startsWith("seal_")),
											seal,
										],
									};
									void saveDocument(nextDoc, { history: true }).then((ok) => {
										if (ok) toast.success("已添加朱文印章");
									});
								}}
								onClearGuofeng={() => {
									if (!document) return;
									const nextDoc = {
										...withoutGuofengEffects(document),
										annotations: document.annotations.filter((a) => !a.id.startsWith("seal_")),
									};
									void saveDocument(nextDoc, { history: true }).then((ok) => {
										if (ok) toast.success("已关闭国风效果");
									});
								}}
							/>

							<MomoViewport
								hasRealPreview={Boolean(hasProject && hasAsset && videoSources.length > 0)}
								wallpaper={hasProject ? editorSettings.wallpaper : customCoverWallpaper}
								realPreviewNode={
									<Preview
										hasProject={hasProject}
										onRecord={() => setMode("rec")}
										hasAsset={hasAsset}
										videoSources={videoSources}
										primaryAssetId={document?.project.primaryAssetId}
										audioTracks={voiceoverRecording ? NO_AUDIO_TRACKS : tl.audioTracks}
										audioSources={videoSources}
										clips={clips}
										zoomRegions={tl.zoomRegions}
										speedRegions={tl.speedRegions}
										playUneditedTimeline={voiceoverRecording}
										cameraFullscreenRegions={tl.cameraFullscreenRegions}
										trimRanges={tl.trimRanges}
										selectedZoomRegionId={tl.selection?.kind === "zoom" ? tl.selection.id : null}
										onZoomFocusChange={tl.updateZoomFocusLive}
										onZoomFocusCommit={() => void tl.commitZoomFocus()}
										annotationRegions={tl.annotationRegions}
										selectedAnnotationId={
											tl.selection?.kind === "annotation" ? tl.selection.id : null
										}
										onSelectAnnotation={(id) => tl.selectRegion("annotation", id)}
										onAnnotationChange={tl.updateAnnotationLive}
										onAnnotationBlurDataChange={(id, blurData) =>
											tl.updateAnnotationLive(id, { blurData })
										}
										onAnnotationCommit={() => void tl.commitAnnotationChange()}
										seekTarget={seekTarget}
										onTimeChange={handleTimeChange}
										onSeek={handleSeek}
										onLoadedMetadata={handleLoadedMetadata}
										onVideoElement={setVideoElement}
										playing={playing}
									/>
								}
								activeClip={activeDemoClip.clip}
								currentTime={activeDemoTime}
								clipProgress={activeDemoClip.progress}
								isPlaying={hasAsset ? playing : demoPlaying}
								onTogglePlay={() => (hasAsset ? togglePlay() : setDemoPlaying((p) => !p))}
								format={activeFormat}
								selectedStyleId={selectedStyleId}
								selectedFilterId={selectedFilterId}
								activeOverlayEffect={activeDemoOverlay?.effectKey ?? "none"}
								textCaption={
									activeDemoOverlay?.kind === "Text" && activeDemoOverlay.label
										? activeDemoOverlay.label
										: demoCaptionText
								}
								showTextCaption={manualTextOverlay || activeDemoOverlay?.kind === "Text"}
								blurStrengthActive={false}
								onStartRecord={() => handleModeChange("rec")}
								onImportVideo={() => void handleImportVideoPicker()}
								onOpenProject={() => setOpenProjectOpen(true)}
							/>

							<div
								role="separator"
								aria-orientation="vertical"
								aria-label="调节 AI 侧边栏宽度"
								title="拖拽调节 AI 侧边栏宽度（双击恢复默认）"
								onPointerDown={handleAiSidebarResizeStart}
								onDoubleClick={() => {
									setAiSidebarWidth(292);
									try {
										globalThis.localStorage?.setItem?.("zhique.aiSidebarWidth.v1", "292");
									} catch {
										// ignore storage write errors
									}
									toast.info("已重置 AI 侧边栏宽度为默认 292px");
								}}
								className="w-2 -mx-1.5 shrink-0 h-full flex items-center justify-center cursor-col-resize group select-none z-20"
							>
								<div className="w-[3px] h-10 rounded-full bg-white/10 group-hover:bg-[#B9E2FA]/75 transition-colors" />
							</div>

							{chatOpen ? (
								<aside
									aria-label={te("shell.aiEditor")}
									style={{ width: aiSidebarWidth }}
									className="shrink-0 h-full momo-surface rounded-[24px] overflow-hidden flex flex-col"
								>
									<ChatStripPanel />
								</aside>
							) : (
								<MomoPromptPanel
									width={aiSidebarWidth}
									mode={promptMode}
									onChangeMode={(m) => {
										setPromptMode(m);
										if (m === "ai") setChatOpen(true);
									}}
									script={draftScript}
									onChangeScript={setDraftScript}
									format={activeFormat}
									onChangeFormat={(fmt) => {
										pushDemoHistory();
										setAspectFormat(fmt);
										if (hasProject) void updateEditorSettings({ aspectRatio: fmt });
									}}
									quality={qualityTier}
									onChangeQuality={(q) => {
										setQualityTier(q);
										toast.success(`导出分辨率已切换为 ${q}`);
									}}
									onSubmitPrompt={(overridePrompt?: string) => {
										const text = (overridePrompt ?? draftScript).trim();
										if (!text) {
											setPromptMode("ai");
											setChatOpen(true);
											return;
										}
										const parsed = interpretMomoDirective(text);
										if (parsed) {
											if (parsed.format || parsed.styleId || parsed.filterId) pushDemoHistory();
											if (parsed.format) {
												setAspectFormat(parsed.format);
												if (hasProject) void updateEditorSettings({ aspectRatio: parsed.format });
											}
											if (parsed.styleId) setSelectedStyleId(parsed.styleId);
											if (parsed.filterId) setSelectedFilterId(parsed.filterId);
											if (parsed.action === "zoom") handleAddZoomAtPlayhead();
											else if (parsed.action === "text") handleAddTextAtPlayhead(text);
											else if (parsed.action === "split") handleSplitAtPlayhead();
											else if (parsed.action === "export") handleExport();
											else if (parsed.action === "record") handleModeChange("rec");
											else if (parsed.summary) toast.success(parsed.summary);
										}
										if (!hasProject) {
											if (!parsed) {
												toast.info("请先录制或导入一段视频，再向 AI 导演发送剪辑指令");
											}
											setDraftScript("");
											return;
										}
										useChatPromptBus.getState().submit(text);
										setPromptMode("ai");
										setChatOpen(true);
										setDraftScript("");
									}}
									onInsertSample={() => {
										const next =
											AI_SAMPLE_PROMPTS[Math.floor(Math.random() * AI_SAMPLE_PROMPTS.length)];
										setDraftScript(next);
									}}
									onNotify={(msg) => toast.info(msg)}
								/>
							)}

							{inspectorOpen ? (
								<FloatingInspector
									facet={facet}
									open={inspectorOpen}
									tl={tl}
									onFacetChange={(f) => {
										setFacet(f);
										setInspectorOpen(true);
									}}
									onToggleOpen={() => setInspectorOpen((v) => !v)}
									clips={tl.clips}
									onEditClip={setEditClipTarget}
									transcriptProps={transcriptProps}
								/>
							) : null}
						</>
					) : mode === "media" ? (
						<div className="flex-1 min-w-0 h-full momo-surface rounded-[24px] overflow-hidden relative">
							<MediaStage
								onAddToTimeline={handleDropAsset}
								onImportWebVideo={importBrowserVideoFile}
							/>
						</div>
					) : (
						<div className="flex-1 min-w-0 h-full momo-surface rounded-[24px] overflow-hidden relative">
							<RecStage
								onStartRecording={() => void handleNewRecording()}
								onClose={() => setMode("edit")}
							/>
						</div>
					)}
				</div>

				{/* Bottom Full-Width 3-Track MOMO Timeline Dock */}
				{showTimeline ? (
					<div className="col-start-2 row-start-3 h-full min-h-0 flex flex-col relative">
						<div
							role="separator"
							aria-orientation="horizontal"
							aria-label={te("shell.resizeTimeline")}
							onPointerDown={startTimelineResize}
							className="absolute -top-1.5 left-4 right-4 h-2 cursor-row-resize z-30"
						/>
						<MomoTimeline
							videoClips={activeVideoList}
							audioClips={activeAudioList}
							overlayClips={activeOverlayList}
							selectedVideoId={
								hasAsset ? (tl.clipSelection ?? activeVideoList[0]?.id ?? "") : selectedDemoVideoId
							}
							selectedAudioId={
								hasAsset
									? (tl.selectedAudioTrackId ?? activeAudioList[0]?.id ?? "")
									: selectedDemoAudioId
							}
							selectedOverlayId={selectedDemoOverlayId}
							activeTrackType={activeTrackType}
							onSelectVideo={(id) => {
								setActiveTrackType("video");
								if (hasAsset) tl.selectClip(id);
								else setSelectedDemoVideoId(id);
							}}
							onSelectAudio={(id) => {
								setActiveTrackType("audio");
								if (hasAsset) tl.selectAudioTrack(id);
								else setSelectedDemoAudioId(id);
							}}
							onSelectOverlay={(id) => {
								setActiveTrackType("overlay");
								setSelectedDemoOverlayId(id);
								if (hasAsset) {
									const isZoom = tl.zoomRegions.some((z) => z.id === id);
									tl.selectRegion(isZoom ? "zoom" : "annotation", id);
								}
							}}
							onMoveVideo={(id, nextStartSec) => {
								if (hasAsset) {
									const currentIndex = tl.clips.findIndex((c) => c.id === id);
									if (currentIndex < 0 || tl.clips.length <= 1) return;
									let targetIndex = tl.clips.length - 1;
									for (let i = 0; i < tl.clips.length; i += 1) {
										const c = tl.clips[i];
										const mid = (c.timelineStartSec + c.timelineEndSec) / 2;
										if (nextStartSec < mid) {
											targetIndex = i;
											break;
										}
									}
									if (targetIndex !== currentIndex) {
										void tl.moveClip(id, targetIndex);
									}
									return;
								}
								setDemoVideoClips((prev) =>
									prev.map((c) => (c.id === id ? { ...c, startSec: nextStartSec } : c)),
								);
							}}
							onTrimVideo={(id, nextStartSec, nextDurationSec) => {
								if (hasAsset) {
									const clip = tl.clips.find((c) => c.id === id);
									if (!clip) return;
									const asset = document?.assets.find((a) => a.id === clip.assetId);
									const deltaStart = nextStartSec - clip.timelineStartSec;
									const nextSourceStart = Math.max(
										0,
										Number((clip.sourceStartSec + deltaStart).toFixed(2)),
									);
									const maxEnd = asset?.durationSec ?? Number.POSITIVE_INFINITY;
									const nextSourceEnd = Math.min(
										maxEnd,
										Math.max(
											nextSourceStart + 0.25,
											Number((nextSourceStart + nextDurationSec).toFixed(2)),
										),
									);
									const prevSourceEnd =
										clip.sourceEndSec ??
										clip.sourceStartSec + (clip.timelineEndSec - clip.timelineStartSec);
									if (
										Math.abs(nextSourceStart - clip.sourceStartSec) < 0.05 &&
										Math.abs(nextSourceEnd - prevSourceEnd) < 0.05
									) {
										return;
									}
									void tl.applyClipEdit(id, nextSourceStart, nextSourceEnd);
									return;
								}
								setDemoVideoClips((prev) =>
									prev.map((c) =>
										c.id === id
											? { ...c, startSec: nextStartSec, durationSec: nextDurationSec }
											: c,
									),
								);
							}}
							onMoveAudio={(id, nextStartSec) => {
								if (hasAsset) {
									const target = mappedRealAudioClips.find((a) => a.id === id);
									const dur = target?.durationSec ?? 5;
									void tl.placeAudioTrack(id, {
										startMs: Math.round(nextStartSec * 1000),
										endMs: Math.round((nextStartSec + dur) * 1000),
									});
									return;
								}
								setDemoAudioClips((prev) =>
									prev.map((a) => (a.id === id ? { ...a, startSec: nextStartSec } : a)),
								);
							}}
							onTrimAudio={(id, nextStartSec, nextDurationSec) => {
								if (hasAsset) {
									const pill = tl.audioTracks.find((a) => a.id === id);
									if (!pill) return;
									const deltaStartMs = Math.round(nextStartSec * 1000) - pill.startMs;
									const nextOffsetMs = Math.max(0, (pill.offsetMs ?? 0) + deltaStartMs);
									void tl.placeAudioTrack(id, {
										startMs: Math.round(nextStartSec * 1000),
										endMs: Math.round((nextStartSec + nextDurationSec) * 1000),
										offsetMs: nextOffsetMs,
									});
									return;
								}
								setDemoAudioClips((prev) =>
									prev.map((a) =>
										a.id === id
											? { ...a, startSec: nextStartSec, durationSec: nextDurationSec }
											: a,
									),
								);
							}}
							onMoveOverlay={(id, nextStartSec) => {
								if (hasAsset) {
									const target = mappedRealOverlayClips.find((o) => o.id === id);
									if (!target) return;
									const startMs = Math.round(nextStartSec * 1000);
									const endMs = Math.round((nextStartSec + target.durationSec) * 1000);
									if (target.kind === "Effect") void tl.updateZoomSpan(id, startMs, endMs);
									else void tl.updateAnnotationSpan(id, startMs, endMs);
									return;
								}
								setDemoOverlayClips((prev) =>
									prev.map((o) => (o.id === id ? { ...o, startSec: nextStartSec } : o)),
								);
							}}
							onEditOverlay={(id) => {
								setActiveTrackType("overlay");
								setSelectedDemoOverlayId(id);
								if (hasAsset) {
									const isZoom = tl.zoomRegions.some((z) => z.id === id);
									tl.selectRegion(isZoom ? "zoom" : "annotation", id);
									setFacet(isZoom ? "cursor" : "transcript");
									setInspectorOpen(true);
									return;
								}
								const item = demoOverlayClips.find((o) => o.id === id);
								if (!item) return;
								if (item.kind === "Text") {
									setDemoCaptionText(item.label);
									setManualTextOverlay(true);
									toast.info(`已选中字幕「${item.label}」，可在顶栏 T 菜单修改文字内容`);
								} else {
									setDemoTimeSec(item.startSec + 0.5);
									toast.info(`已定位至效果「${item.label}」(${item.startSec}s)`);
								}
							}}
							currentTime={activeDemoTime}
							maxSeconds={timelineMaxSec}
							onSeek={(sec) => (hasAsset ? handleSeek(sec) : setDemoTimeSec(sec))}
							isPlaying={hasAsset ? playing : demoPlaying}
							onTogglePlay={() => (hasAsset ? togglePlay() : setDemoPlaying((p) => !p))}
							onJumpSeconds={(delta) =>
								hasAsset
									? handleSeek(Math.max(0, storeCurrentTimeSec + delta))
									: setDemoTimeSec((t) => Math.max(0, Math.min(80, t + delta)))
							}
							onJumpClip={(dir) => {
								if (activeVideoList.length === 0) return;
								const currentIdx = activeVideoList.findIndex(
									(c) =>
										activeDemoTime >= c.startSec && activeDemoTime <= c.startSec + c.durationSec,
								);
								const nextIdx =
									currentIdx === -1
										? 0
										: Math.max(0, Math.min(activeVideoList.length - 1, currentIdx + dir));
								const target = activeVideoList[nextIdx];
								if (target) {
									if (hasAsset) handleSeek(target.startSec);
									else setDemoTimeSec(target.startSec);
								}
							}}
							canUndo={hasProject ? undoStack.length > 0 : demoPast.length > 0}
							canRedo={hasProject ? redoStack.length > 0 : demoFuture.length > 0}
							canDelete={
								hasAsset
									? Boolean(
											tl.selection ||
												(activeTrackType === "audio" && tl.selectedAudioTrackId) ||
												activeVideoList.length > 1,
										)
									: activeTrackType !== "video" || demoVideoClips.length > 1
							}
							onUndo={() => (hasProject ? runUndo() : runDemoUndo())}
							onRedo={() => (hasProject ? runRedo() : runDemoRedo())}
							onSplitSelected={handleSplitAtPlayhead}
							onDeleteSelected={handleDeleteActiveSelection}
							onAddVideoClip={() => void handleImportVideoPicker()}
							onAddAudioClip={() => {
								if (hasAsset) {
									openVoiceoverFlow();
									return;
								}
								if (webAudioInputRef.current) {
									webAudioInputRef.current.click();
									return;
								}
							}}
							onAddOverlayClip={() => handleAddTextAtPlayhead()}
							bookmarkedTimes={bookmarkedTimes}
							compactZoom={compactZoom}
							onToggleCompactZoom={() => setCompactZoom((v) => !v)}
							onNotify={(msg) => toast.info(msg)}
							inspectorOpen={inspectorOpen}
							onToggleInspector={() => setInspectorOpen((v) => !v)}
							onOpenInspectorFacet={(nextFacet) => {
								setFacet(nextFacet);
								setInspectorOpen(true);
							}}
							onAddZoomRegion={handleAddZoomAtPlayhead}
							onAddTextOverlay={() => handleAddTextAtPlayhead()}
						/>
					</div>
				) : null}

				{/* Modals */}
				<OpenProjectModal
					open={openProjectOpen}
					onClose={() => setOpenProjectOpen(false)}
					projects={projectSummaries}
					activeProjectId={projectId}
					onSelect={handleSelectProject}
					onDelete={handleDeleteProject}
					loadRecordings={nativeBridgeClient.aiEdition.recordings}
					onBrowse={handleBrowseProject}
				/>
				<NewProjectModal
					open={newProjectOpen}
					onClose={() => setNewProjectOpen(false)}
					onCreate={handleCreateProject}
				/>
				<EditClipModal
					open={editClipTarget !== null}
					onClose={() => setEditClipTarget(null)}
					clip={editClipTarget}
					assetMeta={
						editClipTarget
							? {
									label:
										document?.assets.find((a) => a.id === editClipTarget.assetId)?.label ??
										editClipTarget.assetId,
									durationSec: document?.assets.find((a) => a.id === editClipTarget.assetId)
										?.durationSec,
								}
							: null
					}
					videoSources={videoSources}
					onApply={(sStart, sEnd, cropRegion) => {
						if (!editClipTarget) return;
						const clipId = editClipTarget.id;
						// One user action, one document, one save. This used to be two calls —
						// `updateClipSourceRange` then `updateClipCrop` — each building its next
						// document from the same pre-Apply one, so the second write clobbered the
						// first and one of the two edits vanished silently (#355). It goes on the
						// shared write queue for the same reason every other timeline edit does:
						// so it can't clobber, or be clobbered by, a save already in flight.
						void enqueueTimelineWrite(() => tl.applyClipEdit(clipId, sStart, sEnd, cropRegion));
						setEditClipTarget(null);
					}}
				/>
				<UnsavedChangesModal
					open={unsavedPrompt !== null}
					onClose={() => {
						unsavedPrompt?.resolve("cancel");
						setUnsavedPrompt(null);
					}}
					action={unsavedPrompt?.action ?? "new"}
					onChoose={handleConfirmUnsaved}
				/>
				<ExportDialog
					open={exportOpen}
					onClose={() => setExportOpen(false)}
					document={document}
					initialQuality={
						qualityTier.startsWith("4K")
							? "source"
							: qualityTier.startsWith("1080")
								? "good"
								: "medium"
					}
					onSetAspectRatio={(aspectRatio) => {
						if (["9:16", "3:4", "1:1", "4:3", "16:9"].includes(aspectRatio)) {
							setAspectFormat(aspectRatio as AspectFormat);
						}
						if (hasProject) void updateEditorSettings({ aspectRatio });
					}}
				/>
				<input
					ref={webVideoInputRef}
					type="file"
					accept=".mp4,.mov,.webm,.mkv,.avi,.m4v,.wmv,.flv,.ts,video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-msvideo,video/x-ms-wmv,video/*"
					className="hidden"
					aria-hidden="true"
					onChange={(e) => void handleBrowserVideoSelected(e)}
				/>
				<input
					ref={webAudioInputRef}
					type="file"
					accept="audio/*"
					className="hidden"
					aria-hidden="true"
					onChange={(e) => void handleBrowserAudioSelected(e)}
				/>
				<audio ref={demoAudioRef} className="hidden" aria-hidden="true" />
				<CommercialLicenseModal />
				<UserAuthModal />
				<AddAudioLayerDialog
					open={voiceoverFlow !== null}
					maxDurationSec={voiceoverFlow?.maxDurationSec ?? 0}
					onClose={() => {
						// Belt and braces: the recorder's own stop handler clears this, but a
						// flow that ends any other way must not leave the timeline muted.
						setVoiceoverRecording(false);
						setVoiceoverFlow(null);
					}}
					onComplete={(assetId, durationSec) => {
						void handleVoiceoverReady(assetId, durationSec);
					}}
					onRecordingStart={handleVoiceoverRecordingStart}
					onRecordingStop={handleVoiceoverRecordingStop}
				/>
			</div>
		</MotionConfig>
	);
}

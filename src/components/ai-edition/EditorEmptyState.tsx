// Empty state for the editor's preview.
//
// Import video + load project + drag/drop on top of the project store: a
// "no project" branch offers `createProject` + `loadProject`, and a
// "has project, no asset" branch offers the file picker + load (for the rare
// user who already has a .openscreen project without media attached).
//
// ponytail: the actions map to project-store operations rather than the
// `nativeBridgeClient.project.*` ones, which this shell no longer uses. The
// deprecated editor and its own `EditorEmptyState` were deleted in 1320121d,
// so this is the single render path for the feature.

import {
	AlertCircle,
	ArrowRight,
	Circle,
	Clapperboard,
	Film,
	FolderOpen,
	Layers,
	Sparkles,
	Upload,
	Wand2,
	X,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useScopedT } from "@/contexts/I18nContext";
import { useProjectStore } from "@/lib/ai-edition/store/projectStore";
import { pick, useIsZh } from "@/lib/commercial/brandCopy";
import { importProjectFile } from "./importProjectFile";
import styles from "./NewEditorShell.module.css";

type DropError = "unsupported-format" | "load-failed" | null;

interface EditorEmptyStateProps {
	/** True when a project exists (so the copy becomes "add a video" not "no project"). */
	hasProject: boolean;
	/** Show the file dialog (Open Video) and a Load Project button when no project is loaded. */
	showLoadProjectButton?: boolean;
	/** Switches the editor to its Record mode. With it, recording leads the first-run screen, the
	 *  way it does in a screen recorder; without it (a project that only lacks media), import does. */
	onRecord?: () => void;
}

export function EditorEmptyState({
	hasProject,
	showLoadProjectButton = true,
	onRecord,
}: EditorEmptyStateProps) {
	const t = useScopedT("editor");
	const tc = useScopedT("common");
	const isZh = useIsZh();
	const [isDraggingOver, setIsDraggingOver] = useState(false);
	const [dropError, setDropError] = useState<DropError>(null);
	const lastDropErrorRef = useRef<Exclude<DropError, null>>("unsupported-format");
	if (dropError !== null) {
		lastDropErrorRef.current = dropError;
	}

	const recordLeads = !hasProject && onRecord !== undefined;
	const createProject = useProjectStore((s) => s.createProject);
	const addAsset = useProjectStore((s) => s.addAsset);
	const loadProject = useProjectStore((s) => s.loadProject);

	const ensureProject = useCallback(async (): Promise<string | null> => {
		const existing = useProjectStore.getState().projectId;
		if (existing) return existing;
		const doc = await createProject(`Project ${new Date().toLocaleString()}`);
		return doc.project.id;
	}, [createProject]);

	const handleImportVideo = useCallback(async () => {
		const result = await window.electronAPI?.openVideoFilePicker?.();
		if (!result || result.canceled || !result.success || !result.path) return;
		try {
			const projectId = await ensureProject();
			if (!projectId) return;
			const label = result.name || result.path.split(/[\\/]/).pop() || "Recording";
			await addAsset(result.path, label);
		} catch (err) {
			setDropError("load-failed");
			// ponytail: surface as a console message only — the dialog above
			// already tells the user something went wrong.
			console.error("Failed to import video", err);
		}
	}, [addAsset, ensureProject]);

	// What the open-file dialog or a drop read: see importProjectFile.
	const openLoadedProject = useCallback(
		async (file: { project?: unknown; storedProjectId?: string }) => {
			const { projectId } = await importProjectFile(file.project, file.storedProjectId);
			await loadProject(projectId);
		},
		[loadProject],
	);

	const handleLoadProject = useCallback(async () => {
		try {
			const result = await window.electronAPI?.loadProjectFile?.();
			if (!result?.success || !result.project) return;
			await openLoadedProject(result);
		} catch {
			setDropError("load-failed");
		}
	}, [openLoadedProject]);

	const handleDragOver = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		if (e.dataTransfer.items.length > 0) {
			setIsDraggingOver(true);
		}
	}, []);

	const handleDragLeave = useCallback((e: React.DragEvent) => {
		if (!e.currentTarget.contains(e.relatedTarget as Node)) {
			setIsDraggingOver(false);
		}
	}, []);

	const handleDrop = useCallback(
		async (e: React.DragEvent) => {
			e.preventDefault();
			setIsDraggingOver(false);
			const files = Array.from(e.dataTransfer.files);
			if (files.length === 0) return;
			// New projects use `.zhiqueproj`; `.openscreen` / `.axcut` still open from older builds.
			const projectFile = files.find((f) =>
				[".zhiqueproj", ".openscreen", ".axcut"].some((ext) => f.name.endsWith(ext)),
			);
			if (!projectFile) {
				setDropError("unsupported-format");
				return;
			}
			let filePath: string;
			try {
				filePath = window.electronAPI?.getPathForFile(projectFile) ?? "";
			} catch {
				setDropError("load-failed");
				return;
			}
			if (!filePath) {
				setDropError("load-failed");
				return;
			}
			const result = await window.electronAPI?.loadProjectFileFromPath?.(filePath);
			if (!result?.success || !result.project) {
				setDropError("load-failed");
				return;
			}
			try {
				await openLoadedProject(result);
			} catch {
				setDropError("load-failed");
			}
		},
		[openLoadedProject],
	);

	return (
		<div
			className={styles.previewEmptyDrop}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
		>
			{isDraggingOver ? (
				<div className={styles.previewEmptyDropOverlay}>
					<Upload className={styles.previewEmptyDropIcon} />
					<p className={styles.previewEmptyDropLabel}>{t("emptyState.dropOverlay")}</p>
				</div>
			) : null}

			<Dialog open={dropError !== null} onOpenChange={(open) => !open && setDropError(null)}>
				<DialogContent className={styles.previewEmptyDialog}>
					<DialogHeader className={styles.previewEmptyDialogHeader}>
						<div className={styles.previewEmptyDialogHeaderInner}>
							<img
								src="./openscreen.png"
								alt=""
								aria-hidden="true"
								className={styles.previewEmptyDialogLogo}
							/>
							<DialogTitle className={styles.previewEmptyDialogTitle}>
								{lastDropErrorRef.current === "unsupported-format"
									? t("emptyState.dropErrors.unsupportedFormatTitle")
									: t("emptyState.dropErrors.couldNotOpenTitle")}
							</DialogTitle>
						</div>
					</DialogHeader>
					<div className={styles.previewEmptyDialogBody}>
						<div className={styles.previewEmptyDialogIcon}>
							<AlertCircle className={styles.previewEmptyDialogAlertIcon} />
						</div>
						<p className={styles.previewEmptyDialogMessage}>
							{lastDropErrorRef.current === "unsupported-format"
								? t("emptyState.dropErrors.unsupportedFormatMessage")
								: t("emptyState.dropErrors.couldNotOpenMessage")}
						</p>
					</div>
					<button
						type="button"
						onClick={() => setDropError(null)}
						className={styles.previewEmptyDialogClose}
					>
						<X className={styles.previewEmptyDialogCloseIcon} />
						{tc("actions.close")}
					</button>
				</DialogContent>
			</Dialog>

			<div className={styles.previewEmptyInner}>
				<div className={styles.previewEmptyBrandBar}>
					<img
						src="./openscreen.png"
						alt=""
						aria-hidden="true"
						className={styles.previewEmptyLogo}
					/>
					<span className={styles.previewEmptyEyebrow}>
						<Sparkles size={12} aria-hidden />
						{pick(isZh, "纸雀 · 折纸寻景工作室", "ZHIQUE STUDIO · ORIGAMI FRAME")}
					</span>
				</div>
				<div className={styles.previewEmptyHeading}>
					<h2 className={styles.previewEmptyTitle}>
						{hasProject ? t("emptyState.titleHasAsset") : t("emptyState.title")}
					</h2>
					<p className={styles.previewEmptyDescription}>
						{hasProject ? t("emptyState.descriptionHasAsset") : t("emptyState.description")}
					</p>
				</div>
				<div className={styles.previewEmptyActions}>
					{recordLeads ? (
						<button type="button" onClick={onRecord} className={styles.previewEmptyPrimaryButton}>
							<Circle className={styles.previewEmptyButtonIcon} fill="currentColor" />
							<span>{t("emptyState.recordButton")}</span>
							<ArrowRight size={15} className={styles.previewEmptyButtonArrow} aria-hidden />
						</button>
					) : null}
					<button
						type="button"
						onClick={() => void handleImportVideo()}
						className={
							recordLeads ? styles.previewEmptySecondaryButton : styles.previewEmptyPrimaryButton
						}
					>
						<Film className={styles.previewEmptyButtonIcon} />
						<span>
							{hasProject ? t("emptyState.importVideoButton") : t("emptyState.newProjectButton")}
						</span>
						<ArrowRight size={15} className={styles.previewEmptyButtonArrow} aria-hidden />
					</button>
					{showLoadProjectButton && !hasProject ? (
						// A link once recording leads: the third way in, and the rarest on a first run.
						<button
							type="button"
							onClick={() => void handleLoadProject()}
							className={
								recordLeads ? styles.previewEmptyLinkButton : styles.previewEmptySecondaryButton
							}
						>
							<FolderOpen className={styles.previewEmptyButtonIcon} />
							<span>{t("emptyState.loadProjectButton")}</span>
						</button>
					) : null}
				</div>
				<div className={styles.previewEmptyMetaBar}>
					<p className={styles.previewEmptyHint}>{t("emptyState.supportedFormats")}</p>
					<p className={styles.previewEmptyDragHint}>
						<Upload className={styles.previewEmptyDragHintIcon} />
						{t("emptyState.dragDropHint")}
					</p>
				</div>
				<section
					className={styles.previewEmptyShowcase}
					aria-label={pick(isZh, "工作室核心能力", "Studio capabilities")}
				>
					<div className={styles.previewEmptyShowcaseHead}>
						<span className={styles.previewEmptyShowcaseTag}>
							{pick(isZh, "工作流概览", "WORKFLOW SUITE")}
						</span>
						<span className={styles.previewEmptyShowcaseVer}>Desktop 2.2</span>
					</div>
					<div className={styles.previewEmptyBento}>
						<article className={styles.previewEmptyBentoCard}>
							<div className={styles.previewEmptyBentoTop}>
								<span className={styles.previewEmptyBentoIcon}>
									<Wand2 size={15} aria-hidden />
								</span>
								<span className={styles.previewEmptyBentoNum}>01</span>
							</div>
							<h3>{pick(isZh, "AI 导演智能剪辑", "AI Director Editing")}</h3>
							<p>
								{pick(
									isZh,
									"自动识别口误停顿、生成高精度双语字幕，并一键完成语义精简与高光缩放。",
									"Trim silences, generate captions, and apply keyframe focus zooms via natural prompts.",
								)}
							</p>
						</article>
						<article className={styles.previewEmptyBentoCard}>
							<div className={styles.previewEmptyBentoTop}>
								<span className={styles.previewEmptyBentoIcon}>
									<Clapperboard size={15} aria-hidden />
								</span>
								<span className={styles.previewEmptyBentoNum}>02</span>
							</div>
							<h3>{pick(isZh, "折纸寻景画框", "Studio Framing & Motion")}</h3>
							<p>
								{pick(
									isZh,
									"电影级背景质感、鼠标焦点丝滑跟随、动态圆角阴影与 3D 透视景深。",
									"Auto cursor zoom-follow, studio backdrops, rounded bezels, and smooth 3D perspective.",
								)}
							</p>
						</article>
						<article className={styles.previewEmptyBentoCard}>
							<div className={styles.previewEmptyBentoTop}>
								<span className={styles.previewEmptyBentoIcon}>
									<Layers size={15} aria-hidden />
								</span>
								<span className={styles.previewEmptyBentoNum}>03</span>
							</div>
							<h3>{pick(isZh, "多轨采集与精编", "Multi-Track Capture & Deck")}</h3>
							<p>
								{pick(
									isZh,
									"屏幕画面、摄像头画中画、系统音频与独立旁白轨道同步录制与无损导出。",
									"Capture screen, webcam PiP, system audio, and independent voiceover layers together.",
								)}
							</p>
						</article>
					</div>
				</section>
			</div>
		</div>
	);
}

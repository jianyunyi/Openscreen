import {
	Crosshair,
	Layers,
	Maximize2,
	Minimize2,
	MoreHorizontal,
	PanelRight,
	Pause,
	Play,
	Plus,
	Redo2,
	RotateCcw,
	RotateCw,
	Scissors,
	SkipBack,
	SkipForward,
	SlidersHorizontal,
	Sparkles,
	Trash2,
	Type,
	Undo2,
	Video,
	Volume2,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import { motion } from "motion/react";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { InspectorFacetShortcut } from "./MomoTopBar";
import { ResilientImage } from "./ResilientImage";
import type { MomoAudioClip, MomoOverlayClip, MomoVideoClip } from "./types";

interface MomoTimelineProps {
	videoClips: MomoVideoClip[];
	audioClips: MomoAudioClip[];
	overlayClips: MomoOverlayClip[];
	selectedVideoId: string;
	selectedAudioId: string;
	selectedOverlayId: string;
	activeTrackType?: "video" | "audio" | "overlay";
	onSelectVideo: (id: string) => void;
	onSelectAudio: (id: string) => void;
	onSelectOverlay: (id: string) => void;
	onMoveVideo?: (id: string, nextStartSec: number) => void;
	onTrimVideo?: (id: string, nextStartSec: number, nextDurationSec: number) => void;
	onMoveAudio?: (id: string, nextStartSec: number) => void;
	onTrimAudio?: (id: string, nextStartSec: number, nextDurationSec: number) => void;
	onMoveOverlay?: (id: string, nextStartSec: number) => void;
	onEditOverlay?: (id: string) => void;
	currentTime: number;
	maxSeconds: number;
	onSeek: (sec: number) => void;
	isPlaying: boolean;
	onTogglePlay: () => void;
	onJumpSeconds: (delta: number) => void;
	onJumpClip: (dir: -1 | 1) => void;
	canUndo: boolean;
	canRedo: boolean;
	canDelete?: boolean;
	onUndo: () => void;
	onRedo: () => void;
	onSplitSelected: () => void;
	onDeleteSelected: () => void;
	onAddVideoClip: () => void;
	onAddAudioClip: () => void;
	onAddOverlayClip?: () => void;
	bookmarkedTimes: number[];
	compactZoom: boolean;
	onToggleCompactZoom: () => void;
	onNotify: (msg: string) => void;
	inspectorOpen?: boolean;
	onToggleInspector?: () => void;
	onOpenInspectorFacet?: (facet: InspectorFacetShortcut) => void;
	onAddZoomRegion?: () => void;
	onAddTextOverlay?: () => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6;
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(z.toFixed(2))));

function buildRulerMarks(maxSec: number, zoom: number): number[] {
	const safe = Math.max(1, maxSec);
	const targetTicks = Math.max(6, Math.min(28, Math.round(12 * zoom)));
	const rawStep = safe / targetTicks;
	const candidates = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
	const step = candidates.find((c) => c >= rawStep) ?? 120;
	const marks: number[] = [];
	for (let t = 0; t <= safe + 0.001; t += step) {
		marks.push(Number(t.toFixed(1)));
	}
	return marks;
}

const AudioWaveSvg: React.FC<{ seed: number; active: boolean }> = React.memo(({ seed, active }) => {
	const pathD = useMemo(() => {
		const points: string[] = [];
		const width = 260;
		const mid = 18;
		const steps = 64;
		for (let i = 0; i <= steps; i++) {
			const x = (i / steps) * width;
			const t = (i / steps) * Math.PI * 10 + seed * 1.9;
			const env = Math.sin((i / steps) * Math.PI);
			const y = mid + (Math.sin(t) * 6.5 + Math.cos(t * 2.3 + seed) * 4.5) * (0.25 + 0.75 * env);
			points.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
		}
		return points.join(" ");
	}, [seed]);

	return (
		<svg
			viewBox="0 0 260 36"
			preserveAspectRatio="none"
			className="w-full h-full"
			aria-hidden="true"
		>
			<path
				d={pathD}
				fill="none"
				stroke={active ? "#DCE4EC" : "#858A94"}
				strokeWidth="1.25"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
});
AudioWaveSvg.displayName = "AudioWaveSvg";

export const MomoTimeline: React.FC<MomoTimelineProps> = React.memo(
	({
		videoClips,
		audioClips,
		overlayClips,
		selectedVideoId,
		selectedAudioId,
		selectedOverlayId,
		activeTrackType = "video",
		onSelectVideo,
		onSelectAudio,
		onSelectOverlay,
		onMoveVideo,
		onTrimVideo,
		onMoveAudio,
		onTrimAudio,
		onMoveOverlay,
		onEditOverlay,
		currentTime,
		maxSeconds,
		onSeek,
		isPlaying,
		onTogglePlay,
		onJumpSeconds,
		onJumpClip,
		canUndo,
		canRedo,
		canDelete,
		onUndo,
		onRedo,
		onSplitSelected,
		onDeleteSelected,
		onAddVideoClip,
		onAddAudioClip,
		onAddOverlayClip,
		bookmarkedTimes,
		compactZoom,
		onToggleCompactZoom,
		onNotify,
		inspectorOpen = false,
		onToggleInspector,
		onOpenInspectorFacet,
		onAddZoomRegion,
		onAddTextOverlay,
	}) => {
		const laneRef = useRef<HTMLDivElement>(null);
		const scrollContainerRef = useRef<HTMLDivElement>(null);
		const menuRef = useRef<HTMLDivElement>(null);
		const draggingRef = useRef(false);
		const [zoomLevel, setZoomLevel] = useState<number>(() => (compactZoom ? 1.8 : 1));

		useEffect(() => {
			setZoomLevel(compactZoom ? 1.8 : 1);
		}, [compactZoom]);
		const [dragPreview, setDragPreview] = useState<{
			kind: "video" | "audio" | "overlay";
			id: string;
			startSec: number;
			durationSec: number;
		} | null>(null);
		const [contextMenu, setContextMenu] = useState<{
			x: number;
			y: number;
			target: "video" | "audio" | "overlay" | "lane";
		} | null>(null);

		useLayoutEffect(() => {
			if (!contextMenu || !menuRef.current) return;
			const rect = menuRef.current.getBoundingClientRect();
			const maxX = Math.max(8, window.innerWidth - rect.width - 8);
			const maxY = Math.max(8, window.innerHeight - rect.height - 8);
			const clampedX = Math.max(8, Math.min(contextMenu.x, maxX));
			const clampedY = Math.max(8, Math.min(contextMenu.y, maxY));
			if (clampedX !== contextMenu.x || clampedY !== contextMenu.y) {
				setContextMenu((prev) => (prev ? { ...prev, x: clampedX, y: clampedY } : null));
			}
		}, [contextMenu]);

		useEffect(() => {
			if (!contextMenu) return;
			const closeOnOutside = (ev: MouseEvent) => {
				if (menuRef.current && menuRef.current.contains(ev.target as Node)) return;
				setContextMenu(null);
			};
			const closeOnKey = (ev: KeyboardEvent) => {
				if (ev.key === "Escape") setContextMenu(null);
			};
			const closeOnScroll = () => setContextMenu(null);
			window.addEventListener("mousedown", closeOnOutside);
			window.addEventListener("keydown", closeOnKey);
			window.addEventListener("scroll", closeOnScroll, true);
			return () => {
				window.removeEventListener("mousedown", closeOnOutside);
				window.removeEventListener("keydown", closeOnKey);
				window.removeEventListener("scroll", closeOnScroll, true);
			};
		}, [contextMenu]);

		const openContextMenu = useCallback(
			(e: React.MouseEvent, target: "video" | "audio" | "overlay" | "lane") => {
				e.preventDefault();
				e.stopPropagation();
				const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 236));
				const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 440));
				setContextMenu({ x, y, target });
			},
			[],
		);

		const startItemDrag = useCallback(
			(
				e: React.PointerEvent,
				kind: "video" | "audio" | "overlay",
				id: string,
				originStartSec: number,
				originDurationSec: number,
				mode: "move" | "trim-left" | "trim-right",
				onCommit: (nextStartSec: number, nextDurationSec: number) => void,
			) => {
				e.stopPropagation();
				const rect = laneRef.current?.getBoundingClientRect();
				if (!rect || rect.width <= 0) return;
				const startClientX = e.clientX;
				const safeMaxLocal = Math.max(1, maxSeconds);
				const pxToSec = (dx: number) => (dx / rect.width) * safeMaxLocal;
				const minDur = 0.3;
				let latestStart = originStartSec;
				let latestDur = originDurationSec;
				let moved = false;

				const onMove = (ev: PointerEvent) => {
					const dSec = pxToSec(ev.clientX - startClientX);
					if (Math.abs(ev.clientX - startClientX) > 2) moved = true;
					if (mode === "move") {
						const clamped = Math.max(
							0,
							Math.min(Math.max(0, safeMaxLocal - originDurationSec), originStartSec + dSec),
						);
						latestStart = Number(clamped.toFixed(2));
						latestDur = originDurationSec;
					} else if (mode === "trim-left") {
						const maxShift = Math.max(0, originDurationSec - minDur);
						const shift = Math.max(-originStartSec, Math.min(maxShift, dSec));
						latestStart = Number((originStartSec + shift).toFixed(2));
						latestDur = Number((originDurationSec - shift).toFixed(2));
					} else {
						const maxDur = Math.max(safeMaxLocal - originStartSec, originDurationSec + 10);
						latestStart = originStartSec;
						latestDur = Number(
							Math.max(minDur, Math.min(maxDur, originDurationSec + dSec)).toFixed(2),
						);
					}
					setDragPreview({ kind, id, startSec: latestStart, durationSec: latestDur });
				};
				const onUp = () => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onUp);
					setDragPreview(null);
					if (
						moved &&
						(Math.abs(latestStart - originStartSec) >= 0.03 ||
							Math.abs(latestDur - originDurationSec) >= 0.03)
					) {
						onCommit(latestStart, latestDur);
					}
				};
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", onUp);
			},
			[maxSeconds],
		);

		const seekAtClientX = useCallback(
			(clientX: number) => {
				const rect = laneRef.current?.getBoundingClientRect();
				if (!rect || rect.width <= 0) return;
				const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
				onSeek(Number((ratio * maxSeconds).toFixed(2)));
			},
			[maxSeconds, onSeek],
		);

		const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
			if ((e.target as HTMLElement).closest('button[data-no-scrub="true"]')) return;
			draggingRef.current = true;
			e.currentTarget.setPointerCapture(e.pointerId);
			seekAtClientX(e.clientX);
		};

		const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
			if (!draggingRef.current) return;
			seekAtClientX(e.clientX);
		};

		const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
			if (!draggingRef.current) return;
			draggingRef.current = false;
			e.currentTarget.releasePointerCapture(e.pointerId);
		};

		const safeMax = Math.max(1, maxSeconds);
		const pct = (sec: number) => `${(Math.max(0, Math.min(safeMax, sec)) / safeMax) * 100}%`;
		const rulerMarks = useMemo(() => buildRulerMarks(safeMax, zoomLevel), [safeMax, zoomLevel]);

		const handleWheelZoom = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
			if (!e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			const factor = e.deltaY < 0 ? 1.15 : 0.87;
			setZoomLevel((prev) => clampZoom(prev * factor));
		}, []);

		return (
			<section
				aria-label="多轨视频时间轴"
				className="flex-1 min-h-0 momo-surface rounded-[24px] flex flex-col select-none overflow-hidden"
			>
				{/* Top Transport Toolbar Row */}
				<div className="h-[54px] shrink-0 px-5 flex items-center justify-between border-b border-white/[0.04]">
					{/* Left: Undo, Redo, Scissors */}
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							onClick={onUndo}
							disabled={!canUndo}
							title="撤销 (Ctrl+Z)"
							aria-label="撤销"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white hover:bg-[#23252A] disabled:opacity-30 disabled:pointer-events-none"
						>
							<Undo2 className="w-4 h-4" strokeWidth={1.7} />
						</button>
						<button
							type="button"
							onClick={onRedo}
							disabled={!canRedo}
							title="重做 (Ctrl+Shift+Z)"
							aria-label="重做"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white hover:bg-[#23252A] disabled:opacity-30 disabled:pointer-events-none"
						>
							<Redo2 className="w-4 h-4" strokeWidth={1.7} />
						</button>
						<button
							type="button"
							onClick={onSplitSelected}
							title="在播放头位置分割"
							aria-label="分割片段"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white hover:bg-[#23252A]"
						>
							<Scissors className="w-4 h-4" strokeWidth={1.7} />
						</button>
					</div>

					{/* Center: -5s, Prev, Big Ice-Blue Play Circle, Next, +5s */}
					<div className="flex items-center gap-3">
						<button
							type="button"
							onClick={() => onJumpSeconds(-5)}
							title="快退 5 秒"
							aria-label="快退 5 秒"
							className="momo-btn relative w-8 h-8 rounded-full flex items-center justify-center text-[#B2B6BE] hover:text-white hover:bg-[#23252A]"
						>
							<RotateCcw className="w-[17px] h-[17px]" strokeWidth={1.65} />
							<span className="absolute text-[7px] font-mono font-semibold mt-[1px]">5</span>
						</button>

						<button
							type="button"
							onClick={() => onJumpClip(-1)}
							title="上一片段"
							aria-label="上一片段"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#D4D7DD] hover:text-white hover:bg-[#23252A]"
						>
							<SkipBack className="w-4 h-4 fill-current" />
						</button>

						<button
							type="button"
							onClick={onTogglePlay}
							title="播放 / 暂停 (Space)"
							aria-label={isPlaying ? "暂停" : "播放"}
							className="momo-sky-btn w-10 h-10 rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
						>
							{isPlaying ? (
								<Pause className="w-4 h-4 fill-current" />
							) : (
								<Play className="w-4 h-4 fill-current translate-x-[1px]" />
							)}
						</button>

						<button
							type="button"
							onClick={() => onJumpClip(1)}
							title="下一片段"
							aria-label="下一片段"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#D4D7DD] hover:text-white hover:bg-[#23252A]"
						>
							<SkipForward className="w-4 h-4 fill-current" />
						</button>

						<button
							type="button"
							onClick={() => onJumpSeconds(5)}
							title="快进 5 秒"
							aria-label="快进 5 秒"
							className="momo-btn relative w-8 h-8 rounded-full flex items-center justify-center text-[#B2B6BE] hover:text-white hover:bg-[#23252A]"
						>
							<RotateCw className="w-[17px] h-[17px]" strokeWidth={1.65} />
							<span className="absolute text-[7px] font-mono font-semibold mt-[1px]">5</span>
						</button>
					</div>

					{/* Right: Delete, Custom Zoom Controls, Fit/Reset */}
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							onClick={onDeleteSelected}
							disabled={canDelete === undefined ? videoClips.length <= 1 : !canDelete}
							title="删除选中项 (Delete)"
							aria-label="删除选中片段"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-[#F48C8C] hover:bg-[#23252A] disabled:opacity-30 disabled:pointer-events-none"
						>
							<Trash2 className="w-4 h-4" strokeWidth={1.7} />
						</button>
						<div
							className="flex items-center gap-1 px-2 py-1 rounded-full bg-[#191B1F] border border-white/[0.06]"
							aria-label="时间轴自定义缩放"
						>
							<button
								type="button"
								onClick={() => setZoomLevel((z) => clampZoom(z - 0.25))}
								disabled={zoomLevel <= MIN_ZOOM}
								title="缩小时间轴"
								aria-label="缩小时间轴"
								className="momo-btn w-6 h-6 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white disabled:opacity-30"
							>
								<ZoomOut className="w-3.5 h-3.5" strokeWidth={1.8} />
							</button>
							<input
								type="range"
								min={MIN_ZOOM}
								max={MAX_ZOOM}
								step={0.05}
								value={zoomLevel}
								onChange={(e) => setZoomLevel(clampZoom(Number(e.target.value)))}
								aria-label="时间轴缩放比例"
								title="拖拽调整时间轴缩放（也可 Ctrl + 滚轮缩放）"
								className="w-20 accent-[#B9E2FA] cursor-pointer h-1"
							/>
							<button
								type="button"
								onClick={() => setZoomLevel((z) => clampZoom(z + 0.25))}
								disabled={zoomLevel >= MAX_ZOOM}
								title="放大时间轴"
								aria-label="放大时间轴"
								className="momo-btn w-6 h-6 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white disabled:opacity-30"
							>
								<ZoomIn className="w-3.5 h-3.5" strokeWidth={1.8} />
							</button>
							<button
								type="button"
								onClick={() => setZoomLevel(1)}
								title="重置为 100% 适配窗口"
								className="font-mono text-[10.5px] text-[#C8CCD4] hover:text-[#B9E2FA] tabular-nums px-1 min-w-[38px] text-center"
							>
								{Math.round(zoomLevel * 100)}%
							</button>
						</div>
						<button
							type="button"
							onClick={() => {
								setZoomLevel((z) => (Math.abs(z - 1) > 0.05 ? 1 : 1.8));
								onToggleCompactZoom();
							}}
							title={Math.abs(zoomLevel - 1) > 0.05 ? "适配窗口宽度 (100%)" : "快速放大 (180%)"}
							aria-label="切换时间轴缩放"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white hover:bg-[#23252A]"
						>
							{Math.abs(zoomLevel - 1) > 0.05 ? (
								<Minimize2 className="w-4 h-4" strokeWidth={1.7} />
							) : (
								<Maximize2 className="w-4 h-4" strokeWidth={1.7} />
							)}
						</button>
						<button
							type="button"
							onClick={() => onNotify("自动吸附与波纹剪辑已开启")}
							title="时间轴选项"
							aria-label="更多时间轴选项"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white hover:bg-[#23252A]"
						>
							<MoreHorizontal className="w-4 h-4" strokeWidth={1.7} />
						</button>
					</div>
				</div>

				{/* Multi-Track Timeline Canvas */}
				<div className="flex-1 min-h-0 px-4 py-3 flex gap-3 overflow-hidden">
					{/* Far-Left Track Type Icons */}
					<div className="w-7 shrink-0 flex flex-col justify-center gap-1.5 items-center text-[#8C9098]">
						{/* Mirrors the ruler's 22px row so the icons stay level with the lanes
						    when the stack is centred in a taller panel. */}
						<div className="h-[22px]" aria-hidden="true" />
						<div className="h-[38px] flex items-center justify-center" title="视频轨">
							<Video className="w-[17px] h-[17px]" strokeWidth={1.6} />
						</div>
						<div className="h-[36px] flex items-center justify-center" title="音轨">
							<Volume2 className="w-[17px] h-[17px]" strokeWidth={1.6} />
						</div>
						<div className="h-[34px] flex items-center justify-center" title="字幕与特效轨">
							<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
								<circle cx="12" cy="8.5" r="4.5" stroke="currentColor" strokeWidth="1.7" />
								<circle cx="8.5" cy="14.5" r="4.5" stroke="currentColor" strokeWidth="1.7" />
								<circle cx="15.5" cy="14.5" r="4.5" stroke="currentColor" strokeWidth="1.7" />
							</svg>
						</div>
					</div>

					{/* Center Interactive Scrubbable Lanes */}
					<div
						ref={scrollContainerRef}
						onWheel={handleWheelZoom}
						className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden flex"
					>
						<div
							ref={laneRef}
							onPointerDown={handlePointerDown}
							onPointerMove={handlePointerMove}
							onPointerUp={handlePointerUp}
							onContextMenu={(e) => {
								seekAtClientX(e.clientX);
								openContextMenu(e, "lane");
							}}
							style={{ width: `${Math.round(zoomLevel * 100)}%`, minWidth: "100%" }}
							className="relative flex flex-col justify-center gap-1.5 cursor-ew-resize shrink-0"
						>
							{/* Dotted Time Ruler */}
							<div className="h-[22px] flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[#8A8E96] relative">
								{rulerMarks.map((sec, idx) => (
									<React.Fragment key={sec}>
										<span className="shrink-0">{sec}s</span>
										{idx < rulerMarks.length - 1 && (
											<span
												aria-hidden="true"
												className="flex-1 flex items-center justify-evenly px-1 text-[#4B4E55] text-[8px] leading-none"
											>
												<span>·</span>
												<span>·</span>
												<span>·</span>
												<span>·</span>
											</span>
										)}
									</React.Fragment>
								))}

								{bookmarkedTimes.map((t) => (
									<button
										key={t}
										type="button"
										data-no-scrub="true"
										onClick={(e) => {
											e.stopPropagation();
											onSeek(t);
										}}
										style={{ left: pct(t) }}
										title={`跳转至书签 ${t}s`}
										aria-label={`跳转至书签 ${t}s`}
										className="absolute -bottom-1 w-2.5 h-2.5 -translate-x-1/2 rounded-full bg-[#B9E2FA] hover:scale-125 transition-transform shadow-[0_0_8px_rgba(185,226,250,0.8)]"
									/>
								))}
							</div>

							{/* Track 1: Video Filmstrip Lane */}
							<div className="h-[38px] relative flex items-center">
								<div className="absolute inset-x-0 top-1/2 h-px bg-white/[0.05] pointer-events-none" />
								{videoClips.map((clip) => {
									const isSelected = clip.id === selectedVideoId && activeTrackType === "video";
									const preview =
										dragPreview?.kind === "video" && dragPreview.id === clip.id
											? dragPreview
											: null;
									const displayStartSec = preview ? preview.startSec : clip.startSec;
									const displayDurationSec = preview ? preview.durationSec : clip.durationSec;
									const stripFrames =
										clip.thumbnails && clip.thumbnails.length > 0
											? clip.thumbnails
											: clip.thumbnail
												? [clip.thumbnail, clip.thumbnail, clip.thumbnail]
												: [];
									return (
										<motion.div
											layout={!preview}
											transition={{ type: "spring", stiffness: 420, damping: 34 }}
											key={clip.id}
											data-no-scrub="true"
											onPointerDown={(e) => {
												if ((e.target as HTMLElement).closest("[data-trim-handle]")) return;
												onSelectVideo(clip.id);
												if (onMoveVideo) {
													startItemDrag(
														e,
														"video",
														clip.id,
														clip.startSec,
														clip.durationSec,
														"move",
														(nextStart) => onMoveVideo(clip.id, nextStart),
													);
												}
											}}
											onClick={(e) => {
												e.stopPropagation();
												onSelectVideo(clip.id);
											}}
											onContextMenu={(e) => {
												onSelectVideo(clip.id);
												openContextMenu(e, "video");
											}}
											style={{
												left: pct(displayStartSec),
												width: pct(displayDurationSec),
											}}
											className={`group absolute top-0 bottom-0 rounded-[11px] overflow-hidden cursor-grab active:cursor-grabbing ${
												preview ? "" : "transition-all duration-150"
											} ${
												isSelected
													? "ring-[1.75px] ring-[#B9E2FA] shadow-[0_0_16px_rgba(185,226,250,0.22)] z-10"
													: clip.id === selectedVideoId
														? "ring-1 ring-[#B9E2FA]/45 opacity-95"
														: "ring-1 ring-white/[0.1] opacity-85 hover:opacity-100 hover:ring-white/30"
											}`}
										>
											{stripFrames.length > 0 ? (
												<div className="w-full h-full grid grid-flow-col auto-cols-fr pointer-events-none">
													{stripFrames.map((src, frameIdx) => (
														<ResilientImage
															key={`${clip.id}-f-${frameIdx}`}
															src={src}
															alt={frameIdx === 0 ? clip.title : ""}
															priority
															className="w-full h-full object-cover"
														/>
													))}
												</div>
											) : (
												<div className="w-full h-full bg-[#191B20] flex items-center px-2.5 pointer-events-none">
													<span className="text-[11px] text-[#9A9EA6] truncate">{clip.title}</span>
												</div>
											)}

											{isSelected && (
												<>
													<span
														data-trim-handle="left"
														onPointerDown={(e) => {
															if (!onTrimVideo) return;
															startItemDrag(
																e,
																"video",
																clip.id,
																clip.startSec,
																clip.durationSec,
																"trim-left",
																(ns, nd) => onTrimVideo(clip.id, ns, nd),
															);
														}}
														title="拖拽裁剪入点"
														className="cursor-ew-resize absolute left-0 top-0 bottom-0 w-2.5 flex items-center justify-center z-20"
													>
														<span className="w-[2.5px] h-[calc(100%-10px)] rounded-full bg-[#B9E2FA]" />
													</span>
													<span
														data-trim-handle="right"
														onPointerDown={(e) => {
															if (!onTrimVideo) return;
															startItemDrag(
																e,
																"video",
																clip.id,
																clip.startSec,
																clip.durationSec,
																"trim-right",
																(ns, nd) => onTrimVideo(clip.id, ns, nd),
															);
														}}
														title="拖拽裁剪或拉长出点"
														className="cursor-ew-resize absolute right-0 top-0 bottom-0 w-2.5 flex items-center justify-center z-20"
													>
														<span className="w-[2.5px] h-[calc(100%-10px)] rounded-full bg-[#B9E2FA]" />
													</span>
												</>
											)}
										</motion.div>
									);
								})}
							</div>

							{/* Track 2: Smooth Sine-Wave Audio Lane */}
							<div className="h-[36px] relative flex items-center">
								<div className="absolute inset-x-0 top-1/2 h-px bg-white/[0.05] pointer-events-none" />
								{audioClips.map((aud) => {
									const isSelected = aud.id === selectedAudioId && activeTrackType === "audio";
									const preview =
										dragPreview?.kind === "audio" && dragPreview.id === aud.id ? dragPreview : null;
									const displayStartSec = preview ? preview.startSec : aud.startSec;
									const displayDurationSec = preview ? preview.durationSec : aud.durationSec;
									return (
										<div
											key={aud.id}
											data-no-scrub="true"
											aria-label={aud.title}
											title={aud.title}
											onPointerDown={(e) => {
												if ((e.target as HTMLElement).closest("[data-trim-handle]")) return;
												onSelectAudio(aud.id);
												if (onMoveAudio) {
													startItemDrag(
														e,
														"audio",
														aud.id,
														aud.startSec,
														aud.durationSec,
														"move",
														(nextStart) => onMoveAudio(aud.id, nextStart),
													);
												}
											}}
											onClick={(e) => {
												e.stopPropagation();
												onSelectAudio(aud.id);
											}}
											onContextMenu={(e) => {
												onSelectAudio(aud.id);
												openContextMenu(e, "audio");
											}}
											style={{
												left: pct(displayStartSec),
												width: pct(displayDurationSec),
											}}
											className={`group absolute top-0 bottom-0 rounded-[11px] px-2 overflow-hidden cursor-grab active:cursor-grabbing ${
												preview ? "" : "transition-all duration-150"
											} flex items-center ${
												isSelected
													? "bg-[#191B1F] border-[1.5px] border-[#B9E2FA] z-10"
													: aud.id === selectedAudioId
														? "bg-[#191B1F] border border-[#B9E2FA]/45"
														: "bg-[#111215] border border-white/[0.1] hover:border-white/25"
											}`}
										>
											<AudioWaveSvg
												seed={aud.waveSeed}
												active={isSelected || aud.id === selectedAudioId}
											/>
											{isSelected && onTrimAudio && (
												<>
													<span
														data-trim-handle="left"
														onPointerDown={(e) => {
															startItemDrag(
																e,
																"audio",
																aud.id,
																aud.startSec,
																aud.durationSec,
																"trim-left",
																(ns, nd) => onTrimAudio(aud.id, ns, nd),
															);
														}}
														title="拖拽裁剪音频入点"
														className="cursor-ew-resize absolute left-0 top-0 bottom-0 w-2.5 flex items-center justify-center z-20"
													>
														<span className="w-[2.5px] h-[calc(100%-10px)] rounded-full bg-[#B9E2FA]" />
													</span>
													<span
														data-trim-handle="right"
														onPointerDown={(e) => {
															startItemDrag(
																e,
																"audio",
																aud.id,
																aud.startSec,
																aud.durationSec,
																"trim-right",
																(ns, nd) => onTrimAudio(aud.id, ns, nd),
															);
														}}
														title="拖拽裁剪或拉长音频出点"
														className="cursor-ew-resize absolute right-0 top-0 bottom-0 w-2.5 flex items-center justify-center z-20"
													>
														<span className="w-[2.5px] h-[calc(100%-10px)] rounded-full bg-[#B9E2FA]" />
													</span>
												</>
											)}
										</div>
									);
								})}
							</div>

							{/* Track 3: Text / Effect / Filter Capsule Lane */}
							<div className="h-[34px] relative flex items-center">
								<div className="absolute inset-x-0 top-1/2 h-px bg-white/[0.05] pointer-events-none" />
								{overlayClips.map((ov) => {
									const isSelected = ov.id === selectedOverlayId && activeTrackType === "overlay";
									const preview =
										dragPreview?.kind === "overlay" && dragPreview.id === ov.id
											? dragPreview
											: null;
									const displayStartSec = preview ? preview.startSec : ov.startSec;
									const displayDurationSec = preview ? preview.durationSec : ov.durationSec;
									return (
										<button
											key={ov.id}
											type="button"
											data-no-scrub="true"
											onPointerDown={(e) => {
												onSelectOverlay(ov.id);
												if (onMoveOverlay) {
													startItemDrag(
														e,
														"overlay",
														ov.id,
														ov.startSec,
														ov.durationSec,
														"move",
														(nextStart) => onMoveOverlay(ov.id, nextStart),
													);
												}
											}}
											onClick={(e) => {
												e.stopPropagation();
												onSelectOverlay(ov.id);
											}}
											onDoubleClick={(e) => {
												e.stopPropagation();
												onEditOverlay?.(ov.id);
											}}
											onContextMenu={(e) => {
												onSelectOverlay(ov.id);
												openContextMenu(e, "overlay");
											}}
											style={{
												left: pct(displayStartSec),
												width: pct(displayDurationSec),
											}}
											className={`momo-btn absolute top-0 bottom-0 rounded-[11px] px-2 flex items-center gap-2 overflow-hidden text-left transition-all cursor-grab active:cursor-grabbing ${
												isSelected
													? "bg-[#1C1E22] border-[1.5px] border-[#B9E2FA] text-[#F2F4F7] z-10"
													: ov.id === selectedOverlayId
														? "bg-[#1C1E22] border border-[#B9E2FA]/45 text-[#ECEFF2]"
														: "bg-[#111215] border border-white/[0.11] text-[#9A9EA6] hover:border-white/25 hover:text-[#ECEFF2]"
											}`}
										>
											<span className="px-2 py-0.5 rounded-full bg-[#26282D] text-[10px] font-medium text-[#D4D7DD] shrink-0">
												{ov.kind}
											</span>
											<span className="text-[11.5px] truncate">{ov.label}</span>
										</button>
									);
								})}
							</div>

							{/* Glowing #B9E2FA Diamond-Capped Vertical Playhead */}
							<div
								aria-hidden="true"
								style={{ left: pct(currentTime) }}
								className="pointer-events-none absolute top-[9px] bottom-0 z-20 -translate-x-1/2 will-change-transform"
							>
								<div className="w-[7px] h-[7px] rotate-45 bg-[#B9E2FA] mx-auto shadow-[0_0_10px_rgba(185,226,250,0.85)]" />
								<div className="w-[1.5px] h-[calc(100%-4px)] bg-[#B9E2FA] mx-auto shadow-[0_0_8px_rgba(185,226,250,0.55)]" />
							</div>
						</div>
					</div>

					{/* Far-Right Circular + Add Track Segment Buttons */}
					<div className="w-8 shrink-0 flex flex-col justify-between pt-[26px] pb-1.5 items-center">
						<button
							type="button"
							onClick={onAddVideoClip}
							title="导入视频片段"
							aria-label="添加视频片段"
							className="momo-btn w-8 h-8 rounded-full bg-[#24262A] hover:bg-[#31343A] text-[#C8CCD4] hover:text-white flex items-center justify-center"
						>
							<Plus className="w-4 h-4" strokeWidth={1.8} />
						</button>
						<button
							type="button"
							onClick={onAddAudioClip}
							title="添加配音 / 音频轨"
							aria-label="添加音频片段"
							className="momo-btn w-8 h-8 rounded-full bg-[#24262A] hover:bg-[#31343A] text-[#C8CCD4] hover:text-white flex items-center justify-center"
						>
							<Plus className="w-4 h-4" strokeWidth={1.8} />
						</button>
						<button
							type="button"
							onClick={onAddOverlayClip}
							title="添加字幕或聚焦特效"
							aria-label="添加字幕或特效"
							className="momo-btn w-8 h-8 rounded-full bg-[#24262A] hover:bg-[#31343A] text-[#C8CCD4] hover:text-white flex items-center justify-center"
						>
							<Plus className="w-4 h-4" strokeWidth={1.8} />
						</button>
					</div>
				</div>

				{contextMenu && (
					<div
						ref={menuRef}
						role="menu"
						aria-label="时间轴快捷操作"
						style={{
							left: contextMenu.x,
							top: contextMenu.y,
							maxHeight: "calc(100vh - 16px)",
							overflowY: "auto",
						}}
						className="fixed z-[9999] w-56 p-1.5 rounded-[18px] bg-[#18191C] border border-white/[0.1] shadow-[0_24px_60px_rgba(0,0,0,0.88)] flex flex-col gap-0.5 text-[12px]"
					>
						<div className="px-2.5 py-1 text-[10.5px] font-medium text-[#7E828A] flex items-center justify-between">
							<span>
								{contextMenu.target === "video"
									? "视频片段"
									: contextMenu.target === "audio"
										? "音频轨道"
										: contextMenu.target === "overlay"
											? "标注与特效"
											: "时间轴位置"}
							</span>
							<span className="font-mono tabular-nums">{currentTime.toFixed(1)}s</span>
						</div>

						{onToggleInspector && (
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									onToggleInspector();
									setContextMenu(null);
								}}
								className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#ECEFF2] hover:bg-[#26282D] flex items-center gap-2"
							>
								<PanelRight className="w-3.5 h-3.5 text-[#B9E2FA]" />
								<span>{inspectorOpen ? "收起右侧属性栏" : "展开右侧属性栏"}</span>
							</button>
						)}

						{onOpenInspectorFacet && (
							<>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										onOpenInspectorFacet("effects");
										setContextMenu(null);
									}}
									className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#D4D7DD] hover:bg-[#26282D] hover:text-white flex items-center gap-2"
								>
									<SlidersHorizontal className="w-3.5 h-3.5 text-[#B9E2FA]" />
									<span>背景与画框细节</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										onOpenInspectorFacet("layout");
										setContextMenu(null);
									}}
									className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#D4D7DD] hover:bg-[#26282D] hover:text-white flex items-center gap-2"
								>
									<Layers className="w-3.5 h-3.5 text-[#B9E2FA]" />
									<span>布局与摄像头画中画</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										onOpenInspectorFacet("transcript");
										setContextMenu(null);
									}}
									className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#D4D7DD] hover:bg-[#26282D] hover:text-white flex items-center gap-2"
								>
									<Sparkles className="w-3.5 h-3.5 text-[#B9E2FA]" />
									<span>智能字幕与文案</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										onOpenInspectorFacet("cursor");
										setContextMenu(null);
									}}
									className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#D4D7DD] hover:bg-[#26282D] hover:text-white flex items-center gap-2"
								>
									<Crosshair className="w-3.5 h-3.5 text-[#B9E2FA]" />
									<span>光标缩放与点击音效</span>
								</button>
							</>
						)}

						<div className="h-px bg-white/[0.06] my-0.5" />

						<button
							type="button"
							role="menuitem"
							onClick={() => {
								onSplitSelected();
								setContextMenu(null);
							}}
							className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#D4D7DD] hover:bg-[#26282D] hover:text-white flex items-center gap-2"
						>
							<Scissors className="w-3.5 h-3.5 text-[#B9E2FA]" />
							<span>在播放头分割片段 (S)</span>
						</button>

						{onAddZoomRegion && (
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									onAddZoomRegion();
									setContextMenu(null);
								}}
								className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#D4D7DD] hover:bg-[#26282D] hover:text-white flex items-center gap-2"
							>
								<Crosshair className="w-3.5 h-3.5 text-[#B9E2FA]" />
								<span>添加聚焦缩放 (Z)</span>
							</button>
						)}

						{(onAddTextOverlay || onAddOverlayClip) && (
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									(onAddTextOverlay ?? onAddOverlayClip)?.();
									setContextMenu(null);
								}}
								className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-[#D4D7DD] hover:bg-[#26282D] hover:text-white flex items-center gap-2"
							>
								<Type className="w-3.5 h-3.5 text-[#B9E2FA]" />
								<span>添加文字标注</span>
							</button>
						)}

						{(() => {
							const isItemTarget = contextMenu.target !== "lane";
							const isSingleVideoLocked =
								contextMenu.target === "video" && videoClips.length <= 1 && canDelete === false;
							const deleteEnabled =
								contextMenu.target === "audio" || contextMenu.target === "overlay"
									? true
									: contextMenu.target === "video"
										? canDelete !== false || videoClips.length > 1
										: Boolean(canDelete);
							if (!isItemTarget && !deleteEnabled) return null;
							const deleteLabel =
								contextMenu.target === "video"
									? "删除视频片段 (Del)"
									: contextMenu.target === "audio"
										? "删除音频轨道 (Del)"
										: contextMenu.target === "overlay"
											? "删除标注与特效 (Del)"
											: "删除选中项 (Del)";
							return (
								<button
									type="button"
									role="menuitem"
									disabled={!deleteEnabled}
									title={isSingleVideoLocked ? "至少保留 1 个视频片段" : undefined}
									onClick={() => {
										if (!deleteEnabled) return;
										onDeleteSelected();
										setContextMenu(null);
									}}
									className="momo-btn w-full px-2.5 py-1.5 rounded-[12px] text-left text-rose-400 hover:bg-rose-500/15 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent flex items-center gap-2"
								>
									<Trash2 className="w-3.5 h-3.5 shrink-0" />
									<span>{deleteLabel}</span>
								</button>
							);
						})()}

						{(canUndo || canRedo) && (
							<>
								<div className="h-px bg-white/[0.06] my-0.5" />
								<div className="flex items-center gap-1 px-1">
									<button
										type="button"
										disabled={!canUndo}
										onClick={() => {
											onUndo();
											setContextMenu(null);
										}}
										className="momo-btn flex-1 py-1.5 rounded-[10px] text-[#B8BCC4] hover:bg-[#26282D] hover:text-white disabled:opacity-35 flex items-center justify-center gap-1"
									>
										<Undo2 className="w-3 h-3" />
										<span>撤销</span>
									</button>
									<button
										type="button"
										disabled={!canRedo}
										onClick={() => {
											onRedo();
											setContextMenu(null);
										}}
										className="momo-btn flex-1 py-1.5 rounded-[10px] text-[#B8BCC4] hover:bg-[#26282D] hover:text-white disabled:opacity-35 flex items-center justify-center gap-1"
									>
										<Redo2 className="w-3 h-3" />
										<span>重做</span>
									</button>
								</div>
							</>
						)}
					</div>
				)}
			</section>
		);
	},
);

MomoTimeline.displayName = "MomoTimeline";

import {
	Maximize2,
	Minimize2,
	MoreHorizontal,
	Pause,
	Play,
	Plus,
	Redo2,
	RotateCcw,
	RotateCw,
	Scissors,
	SkipBack,
	SkipForward,
	Trash2,
	Undo2,
	Video,
	Volume2,
} from "lucide-react";
import { motion } from "motion/react";
import React, { useCallback, useMemo, useRef } from "react";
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
}

const MAJOR_MARKS = Array.from({ length: 17 }, (_, i) => i * 5);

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
	}) => {
		const laneRef = useRef<HTMLDivElement>(null);
		const draggingRef = useRef(false);

		const startItemDrag = useCallback(
			(
				e: React.PointerEvent,
				originStartSec: number,
				originDurationSec: number,
				mode: "move" | "trim-left" | "trim-right",
				onUpdate: (nextStartSec: number, nextDurationSec: number) => void,
			) => {
				e.stopPropagation();
				const rect = laneRef.current?.getBoundingClientRect();
				if (!rect || rect.width <= 0) return;
				const startClientX = e.clientX;
				const safeMaxLocal = Math.max(1, maxSeconds);
				const pxToSec = (dx: number) => (dx / rect.width) * safeMaxLocal;

				const onMove = (ev: PointerEvent) => {
					const dSec = pxToSec(ev.clientX - startClientX);
					if (mode === "move") {
						const clamped = Math.max(
							0,
							Math.min(safeMaxLocal - originDurationSec, originStartSec + dSec),
						);
						onUpdate(Number(clamped.toFixed(2)), originDurationSec);
					} else if (mode === "trim-left") {
						const maxShift = originDurationSec - 1;
						const shift = Math.max(-originStartSec, Math.min(maxShift, dSec));
						onUpdate(
							Number((originStartSec + shift).toFixed(2)),
							Number((originDurationSec - shift).toFixed(2)),
						);
					} else {
						const maxDur = safeMaxLocal - originStartSec;
						const nextDur = Math.max(1, Math.min(maxDur, originDurationSec + dSec));
						onUpdate(originStartSec, Number(nextDur.toFixed(2)));
					}
				};
				const onUp = () => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onUp);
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

					{/* Right: Delete, Fit/Zoom, More */}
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
						<button
							type="button"
							onClick={onToggleCompactZoom}
							title={compactZoom ? "展开时间轴比例" : "适配窗口宽度"}
							aria-label="切换时间轴缩放"
							className="momo-btn w-8 h-8 rounded-full flex items-center justify-center text-[#A0A4AC] hover:text-white hover:bg-[#23252A]"
						>
							{compactZoom ? (
								<Maximize2 className="w-4 h-4" strokeWidth={1.7} />
							) : (
								<Minimize2 className="w-4 h-4" strokeWidth={1.7} />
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
					<div className="w-7 shrink-0 flex flex-col justify-between pt-[26px] pb-1.5 items-center text-[#8C9098]">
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
					<div className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden flex">
						<div
							ref={laneRef}
							onPointerDown={handlePointerDown}
							onPointerMove={handlePointerMove}
							onPointerUp={handlePointerUp}
							className={`relative flex flex-col justify-between cursor-ew-resize shrink-0 ${
								compactZoom ? "w-[180%]" : "w-full"
							}`}
						>
							{/* Dotted Time Ruler */}
							<div className="h-[22px] flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[#8A8E96] relative">
								{MAJOR_MARKS.map((sec, idx) => (
									<React.Fragment key={sec}>
										<span className="shrink-0">{sec}s</span>
										{idx < MAJOR_MARKS.length - 1 && (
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
									return (
										<motion.div
											layout
											transition={{ type: "spring", stiffness: 420, damping: 34 }}
											key={clip.id}
											data-no-scrub="true"
											onPointerDown={(e) => {
												if ((e.target as HTMLElement).dataset.trimHandle) return;
												onSelectVideo(clip.id);
												if (onMoveVideo) {
													startItemDrag(e, clip.startSec, clip.durationSec, "move", (nextStart) =>
														onMoveVideo(clip.id, nextStart),
													);
												}
											}}
											onClick={(e) => {
												e.stopPropagation();
												onSelectVideo(clip.id);
											}}
											style={{
												left: pct(clip.startSec),
												width: pct(clip.durationSec),
											}}
											className={`group absolute top-0 bottom-0 rounded-[11px] overflow-hidden cursor-grab active:cursor-grabbing transition-all duration-150 ${
												isSelected
													? "ring-[1.75px] ring-[#B9E2FA] shadow-[0_0_16px_rgba(185,226,250,0.22)] z-10"
													: clip.id === selectedVideoId
														? "ring-1 ring-[#B9E2FA]/45 opacity-95"
														: "ring-1 ring-white/[0.1] opacity-85 hover:opacity-100 hover:ring-white/30"
											}`}
										>
											<div className="w-full h-full grid grid-cols-3 pointer-events-none">
												<ResilientImage
													src={clip.thumbnail}
													alt={clip.title}
													priority
													className="w-full h-full object-cover"
												/>
												<ResilientImage
													src={clip.thumbnail}
													alt=""
													priority
													className="w-full h-full object-cover scale-105"
												/>
												<ResilientImage
													src={clip.thumbnail}
													alt=""
													priority
													className="w-full h-full object-cover"
												/>
											</div>

											{isSelected && (
												<>
													<span
														data-trim-handle="left"
														onPointerDown={(e) => {
															if (!onTrimVideo) return;
															startItemDrag(
																e,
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
																clip.startSec,
																clip.durationSec,
																"trim-right",
																(ns, nd) => onTrimVideo(clip.id, ns, nd),
															);
														}}
														title="拖拽裁剪出点"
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
									return (
										<div
											key={aud.id}
											data-no-scrub="true"
											onPointerDown={(e) => {
												onSelectAudio(aud.id);
												if (onMoveAudio) {
													startItemDrag(e, aud.startSec, aud.durationSec, "move", (nextStart) =>
														onMoveAudio(aud.id, nextStart),
													);
												}
											}}
											onClick={(e) => {
												e.stopPropagation();
												onSelectAudio(aud.id);
											}}
											style={{
												left: pct(aud.startSec),
												width: pct(aud.durationSec),
											}}
											className={`absolute top-0 bottom-0 rounded-[11px] px-2 overflow-hidden cursor-grab active:cursor-grabbing transition-all duration-150 flex items-center ${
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
										</div>
									);
								})}
							</div>

							{/* Track 3: Text / Effect / Filter Capsule Lane */}
							<div className="h-[34px] relative flex items-center mb-1">
								<div className="absolute inset-x-0 top-1/2 h-px bg-white/[0.05] pointer-events-none" />
								{overlayClips.map((ov) => {
									const isSelected = ov.id === selectedOverlayId && activeTrackType === "overlay";
									return (
										<button
											key={ov.id}
											type="button"
											data-no-scrub="true"
											onPointerDown={(e) => {
												onSelectOverlay(ov.id);
												if (onMoveOverlay) {
													startItemDrag(e, ov.startSec, ov.durationSec, "move", (nextStart) =>
														onMoveOverlay(ov.id, nextStart),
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
											style={{
												left: pct(ov.startSec),
												width: pct(ov.durationSec),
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
			</section>
		);
	},
);

MomoTimeline.displayName = "MomoTimeline";

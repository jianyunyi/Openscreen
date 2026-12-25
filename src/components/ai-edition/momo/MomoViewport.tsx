import { Circle, Film, FolderOpen, Pause, Play } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import React, { useEffect, useMemo, useRef } from "react";
import { wallpaperStyle } from "@/lib/wallpaper";
import { ResilientImage } from "./ResilientImage";
import { FILTER_OPTIONS, STYLE_OPTIONS } from "./studioData";
import type { AspectFormat, MomoVideoClip } from "./types";

interface MomoViewportProps {
	hasRealPreview: boolean;
	realPreviewNode: React.ReactNode;
	activeClip: MomoVideoClip;
	currentTime: number;
	clipProgress: number;
	isPlaying: boolean;
	onTogglePlay: () => void;
	format: AspectFormat;
	selectedStyleId: string;
	selectedFilterId: string;
	wallpaper?: string;
	activeOverlayEffect: "none" | "text" | "blur" | "bright-summer";
	textCaption: string;
	showTextCaption: boolean;
	blurStrengthActive: boolean;
	onStartRecord: () => void;
	onImportVideo: () => void;
	onOpenProject: () => void;
}

export const MomoViewport: React.FC<MomoViewportProps> = React.memo(
	({
		hasRealPreview,
		realPreviewNode,
		activeClip,
		currentTime,
		clipProgress,
		isPlaying,
		onTogglePlay,
		format,
		selectedStyleId,
		selectedFilterId,
		wallpaper,
		activeOverlayEffect,
		textCaption,
		showTextCaption,
		blurStrengthActive,
		onStartRecord,
		onImportVideo,
		onOpenProject,
	}) => {
		const videoRef = useRef<HTMLVideoElement | null>(null);
		const selectedStyle = useMemo(
			() => STYLE_OPTIONS.find((s) => s.id === selectedStyleId),
			[selectedStyleId],
		);

		useEffect(() => {
			const el = videoRef.current;
			if (!el || !activeClip.videoUrl) return;
			const targetLocalSec = Math.max(0, currentTime - activeClip.startSec);
			if (Math.abs(el.currentTime - targetLocalSec) > 0.35) {
				try {
					el.currentTime = targetLocalSec;
				} catch {
					// media not ready
				}
			}
			if (isPlaying && el.paused) {
				void el.play().catch(() => {
					// autoplay blocked or aborted
				});
			} else if (!isPlaying && !el.paused) {
				el.pause();
			}
		}, [activeClip.videoUrl, activeClip.startSec, currentTime, isPlaying]);

		const combinedFilter = useMemo(() => {
			const style = selectedStyle;
			const flt = FILTER_OPTIONS.find((f) => f.id === selectedFilterId);
			const parts: string[] = [];

			if (style && style.cssFilter !== "none") parts.push(style.cssFilter);
			if (flt && flt.canvasFilter !== "none") parts.push(flt.canvasFilter);
			if (activeOverlayEffect === "bright-summer") {
				parts.push("brightness(1.1) saturate(1.24) contrast(1.04)");
			}
			if (blurStrengthActive) {
				parts.push("blur(2px)");
			}

			return parts.length > 0 ? parts.join(" ") : "none";
		}, [selectedStyle, selectedFilterId, activeOverlayEffect, blurStrengthActive]);

		const motionTransform = useMemo(() => {
			const effectZoom = activeOverlayEffect === "blur" ? 0.14 : 0;
			const scale = 1.0 + 0.055 * clipProgress + effectZoom;
			const tx = Math.sin(clipProgress * Math.PI) * 6;
			return `scale(${scale.toFixed(4)}) translate3d(${tx.toFixed(2)}px, 0px, 0px)`;
		}, [clipProgress, activeOverlayEffect]);

		const containerSizing = useMemo(() => {
			switch (format) {
				case "9:16":
					return "h-full aspect-[9/16] max-w-full";
				case "3:4":
					return "h-full aspect-[3/4] max-w-full";
				case "1:1":
					return "h-full aspect-square max-w-full";
				case "16:9":
					return "w-full aspect-video max-h-full";
				case "4:3":
				default:
					return "w-full h-full";
			}
		}, [format]);

		if (hasRealPreview) {
			return (
				<section
					aria-label="视频预览画布"
					className="flex-1 min-w-0 h-full flex items-center justify-center relative overflow-hidden"
				>
					<div
						style={{
							filter: combinedFilter,
						}}
						className={`relative rounded-[24px] overflow-hidden bg-[#101215] transition-[filter] duration-300 ease-out ${containerSizing}`}
					>
						{realPreviewNode}
					</div>
				</section>
			);
		}

		return (
			<section
				aria-label="视频预览画布"
				className="flex-1 min-w-0 h-full flex items-center justify-center relative overflow-hidden"
			>
				<motion.div
					layout
					transition={{ type: "spring", stiffness: 320, damping: 32 }}
					style={wallpaper ? wallpaperStyle(wallpaper) : undefined}
					className={`relative rounded-[24px] overflow-hidden bg-[#101215] select-none ${containerSizing}`}
				>
					<AnimatePresence mode="sync">
						<motion.div
							key={activeClip.id}
							initial={{ opacity: 0.25 }}
							animate={{ opacity: 1 }}
							exit={{ opacity: 0 }}
							transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
							className="absolute inset-0 flex items-center justify-center transition-[padding] duration-300 ease-out"
							style={{
								padding: selectedStyle?.padding
									? `${Math.round(selectedStyle.padding * 0.35)}px`
									: "0px",
							}}
						>
							<div
								className="w-full h-full overflow-hidden will-change-transform transition-[filter,transform,border-radius,box-shadow] duration-300 ease-out"
								style={{
									transform: motionTransform,
									filter: combinedFilter,
									borderRadius: selectedStyle?.borderRadius
										? `${selectedStyle.borderRadius}px`
										: "0px",
									boxShadow: selectedStyle?.shadowIntensity
										? `0 20px 50px rgba(0, 0, 0, ${Math.min(0.85, selectedStyle.shadowIntensity)})`
										: "none",
								}}
							>
								{activeClip.videoUrl ? (
									<video
										ref={videoRef}
										src={activeClip.videoUrl}
										muted
										playsInline
										className="w-full h-full object-cover"
									/>
								) : (
									<ResilientImage
										src={activeClip.thumbnail}
										alt={activeClip.title}
										priority
										className="w-full h-full object-cover"
									/>
								)}
							</div>
						</motion.div>
					</AnimatePresence>

					{/* Text Overlay Caption */}
					<AnimatePresence>
						{showTextCaption && (
							<motion.div
								initial={{ opacity: 0, y: 10, scale: 0.96 }}
								animate={{ opacity: 1, y: 0, scale: 1 }}
								exit={{ opacity: 0, y: 8, scale: 0.96 }}
								transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
								className="pointer-events-none absolute inset-x-6 bottom-16 flex justify-center z-10"
							>
								<span className="px-4 py-1.5 rounded-full bg-black/55 backdrop-blur-md text-[15px] font-display font-semibold text-white tracking-tight shadow-[0_6px_24px_rgba(0,0,0,0.45)]">
									{textCaption}
								</span>
							</motion.div>
						)}
					</AnimatePresence>

					{/* Click-to-Play Canvas Surface */}
					<button
						type="button"
						onClick={onTogglePlay}
						aria-label={isPlaying ? "暂停预览" : "播放预览"}
						className="group absolute inset-0 z-10 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#B9E2FA]"
					>
						<span className="w-[52px] h-[52px] rounded-full bg-black/50 backdrop-blur-md border border-white/15 flex items-center justify-center text-white opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]">
							{isPlaying ? (
								<Pause className="w-5 h-5 fill-current" />
							) : (
								<Play className="w-5 h-5 fill-current translate-x-0.5" />
							)}
						</span>
					</button>
				</motion.div>

				{/* Compact bottom quick-start bar pinned cleanly to viewport container */}
				<div className="absolute bottom-3 inset-x-2 z-20 flex items-center justify-center pointer-events-none">
					<div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 max-w-full px-2 py-1.5 rounded-[18px] sm:rounded-full bg-black/75 backdrop-blur-md border border-white/10 shadow-[0_8px_28px_rgba(0,0,0,0.45)]">
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onStartRecord();
							}}
							className="momo-sky-btn h-7 xl:h-8 px-2.5 xl:px-4 rounded-full text-[11px] xl:text-[12px] font-semibold flex items-center gap-1 xl:gap-1.5 whitespace-nowrap shrink-0"
						>
							<Circle className="w-2.5 h-2.5 xl:w-3 xl:h-3 fill-current" />
							<span>开始录制</span>
						</button>
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onImportVideo();
							}}
							className="momo-btn h-7 xl:h-8 px-2.5 xl:px-3.5 rounded-full bg-[#1C1D20] hover:bg-[#27292D] text-[11px] xl:text-[12px] font-medium text-[#ECEFF2] flex items-center gap-1 xl:gap-1.5 whitespace-nowrap shrink-0"
						>
							<Film className="w-3 h-3 xl:w-3.5 xl:h-3.5 text-[#B9E2FA]" />
							<span>导入视频</span>
						</button>
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onOpenProject();
							}}
							className="momo-btn h-7 xl:h-8 px-2.5 xl:px-3.5 rounded-full bg-[#1C1D20] hover:bg-[#27292D] text-[11px] xl:text-[12px] font-medium text-[#ECEFF2] flex items-center gap-1 xl:gap-1.5 whitespace-nowrap shrink-0"
						>
							<FolderOpen className="w-3 h-3 xl:w-3.5 xl:h-3.5 text-[#B9E2FA]" />
							<span>打开工程</span>
						</button>
					</div>
				</div>
			</section>
		);
	},
);

MomoViewport.displayName = "MomoViewport";

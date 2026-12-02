import { FILTER_OPTIONS, MOMO_ASSETS, STYLE_OPTIONS } from "./studioData";
import type { AspectFormat, MomoAudioClip, MomoOverlayClip, MomoVideoClip } from "./types";

export interface ProbedBrowserMedia {
	url: string;
	title: string;
	durationSec: number;
	thumbnail: string;
}

/** Probe a locally chosen browser File (<video> or <audio>) for real duration and poster frame. */
export async function probeBrowserMediaFile(
	file: File,
	kind: "video" | "audio",
): Promise<ProbedBrowserMedia> {
	const url = URL.createObjectURL(file);
	const title = file.name.replace(/\.[^.]+$/, "") || (kind === "video" ? "导入视频" : "导入音频");

	if (kind === "audio") {
		const durationSec = await new Promise<number>((resolve) => {
			const audio = document.createElement("audio");
			audio.preload = "metadata";
			audio.onloadedmetadata = () => {
				resolve(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 10);
			};
			audio.onerror = () => resolve(10);
			audio.src = url;
		});
		return { url, title, durationSec: Math.max(1, Number(durationSec.toFixed(1))), thumbnail: "" };
	}

	return new Promise<ProbedBrowserMedia>((resolve) => {
		const video = document.createElement("video");
		video.preload = "metadata";
		video.muted = true;
		video.playsInline = true;

		let settled = false;
		const finish = (durationSec: number, thumbnail: string) => {
			if (settled) return;
			settled = true;
			resolve({
				url,
				title,
				durationSec: Math.max(1, Number(durationSec.toFixed(1))),
				thumbnail,
			});
		};

		video.onloadedmetadata = () => {
			const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 12;
			try {
				video.currentTime = Math.min(1, dur * 0.2);
			} catch {
				finish(dur, MOMO_ASSETS.knittedHero);
			}
		};

		video.onseeked = () => {
			const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 12;
			try {
				const w = video.videoWidth || 640;
				const h = video.videoHeight || 360;
				const canvas = document.createElement("canvas");
				canvas.width = Math.min(480, w);
				canvas.height = Math.round((Math.min(480, w) * h) / Math.max(1, w));
				const ctx = canvas.getContext("2d");
				if (ctx) {
					ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
					finish(dur, canvas.toDataURL("image/jpeg", 0.78));
					return;
				}
			} catch {
				// fallback thumbnail below
			}
			finish(dur, MOMO_ASSETS.knittedHero);
		};

		video.onerror = () => finish(12, MOMO_ASSETS.knittedHero);
		video.src = url;
	});
}

/**
 * Extract evenly-spaced real filmstrip thumbnails from a video source within [startSec, endSec].
 * Returns an empty array if decoding fails or runs in a headless environment without video support.
 */
export async function extractVideoFilmstripFrames(
	videoSrc: string,
	startSec: number,
	endSec: number,
	count = 4,
): Promise<string[]> {
	if (!videoSrc || typeof document === "undefined" || count <= 0) return [];
	return new Promise<string[]>((resolve) => {
		const video = document.createElement("video");
		video.preload = "auto";
		video.muted = true;
		video.playsInline = true;

		let settled = false;
		let timeoutId: number | undefined;

		const cleanup = () => {
			if (timeoutId !== undefined) window.clearTimeout(timeoutId);
			video.onloadeddata = null;
			video.onseeked = null;
			video.onerror = null;
			try {
				video.removeAttribute("src");
				video.load();
			} catch {
				// ignore cleanup failure
			}
		};

		const done = (frames: string[]) => {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(frames);
		};

		timeoutId = window.setTimeout(() => done([]), 6000);

		const frames: string[] = [];
		let targets: number[] = [];
		let step = 0;

		const captureCurrentFrame = () => {
			try {
				const w = video.videoWidth || 320;
				const h = video.videoHeight || 180;
				const targetW = 160;
				const targetH = Math.max(48, Math.round((targetW * h) / Math.max(1, w)));
				const canvas = document.createElement("canvas");
				canvas.width = targetW;
				canvas.height = targetH;
				const ctx = canvas.getContext("2d");
				if (ctx) {
					ctx.drawImage(video, 0, 0, targetW, targetH);
					frames.push(canvas.toDataURL("image/jpeg", 0.72));
				}
			} catch {
				// ignore canvas taint or decode errors
			}
		};

		const seekNext = () => {
			if (step >= targets.length) {
				done(frames);
				return;
			}
			try {
				video.currentTime = targets[step];
			} catch {
				done(frames);
			}
		};

		video.onloadeddata = () => {
			const mediaDur =
				Number.isFinite(video.duration) && video.duration > 0 ? video.duration : endSec;
			const safeStart = Math.max(0, Math.min(startSec, Math.max(0, mediaDur - 0.1)));
			const safeEnd = Math.max(safeStart + 0.1, Math.min(endSec, mediaDur));
			const span = safeEnd - safeStart;
			targets = Array.from({ length: count }, (_, i) =>
				Number((safeStart + (span * (i + 0.5)) / count).toFixed(3)),
			);
			step = 0;
			seekNext();
		};

		video.onseeked = () => {
			captureCurrentFrame();
			step += 1;
			seekNext();
		};

		video.onerror = () => done([]);
		video.src = videoSrc;
	});
}

/** Render the active showcase/browser frame with applied filters & caption and download as PNG. */
export async function exportDemoCanvasFrame(params: {
	sourceUrl: string;
	isVideo: boolean;
	videoTimeSec?: number;
	filterCss: string;
	captionText?: string;
	format: AspectFormat;
	qualityLabel: string;
	fileNameBase: string;
}): Promise<boolean> {
	const [wRatio, hRatio] = params.format.split(":").map(Number);
	const longEdge = params.qualityLabel.startsWith("4K")
		? 2160
		: params.qualityLabel.startsWith("1080")
			? 1440
			: 960;
	const aspect = (wRatio || 4) / (hRatio || 3);
	const outW = aspect >= 1 ? longEdge : Math.round(longEdge * aspect);
	const outH = aspect >= 1 ? Math.round(longEdge / aspect) : longEdge;

	const canvas = document.createElement("canvas");
	canvas.width = outW;
	canvas.height = outH;
	const ctx = canvas.getContext("2d");
	if (!ctx) return false;

	ctx.fillStyle = "#0F1114";
	ctx.fillRect(0, 0, outW, outH);

	const drawSource = (el: HTMLImageElement | HTMLVideoElement, srcW: number, srcH: number) => {
		const scale = Math.max(outW / Math.max(1, srcW), outH / Math.max(1, srcH));
		const dw = srcW * scale;
		const dh = srcH * scale;
		const dx = (outW - dw) / 2;
		const dy = (outH - dh) / 2;
		ctx.save();
		if (params.filterCss && params.filterCss !== "none") {
			ctx.filter = params.filterCss;
		}
		ctx.drawImage(el, dx, dy, dw, dh);
		ctx.restore();

		if (params.captionText?.trim()) {
			const fontSize = Math.round(outH * 0.036);
			ctx.save();
			ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
			const metrics = ctx.measureText(params.captionText);
			const pillW = metrics.width + fontSize * 1.8;
			const pillH = fontSize * 1.9;
			const pillX = (outW - pillW) / 2;
			const pillY = outH - pillH - Math.round(outH * 0.08);
			ctx.fillStyle = "rgba(0, 0, 0, 0.58)";
			ctx.beginPath();
			ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
			ctx.fill();
			ctx.fillStyle = "#FFFFFF";
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillText(params.captionText, outW / 2, pillY + pillH / 2 + 1);
			ctx.restore();
		}
	};

	const ok = await new Promise<boolean>((resolve) => {
		if (params.isVideo) {
			const v = document.createElement("video");
			v.crossOrigin = "anonymous";
			v.muted = true;
			v.playsInline = true;
			v.onloadeddata = () => {
				try {
					v.currentTime = Math.max(0, params.videoTimeSec ?? 0);
				} catch {
					drawSource(v, v.videoWidth || outW, v.videoHeight || outH);
					resolve(true);
				}
			};
			v.onseeked = () => {
				drawSource(v, v.videoWidth || outW, v.videoHeight || outH);
				resolve(true);
			};
			v.onerror = () => resolve(false);
			v.src = params.sourceUrl;
			return;
		}
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.onload = () => {
			drawSource(img, img.naturalWidth || outW, img.naturalHeight || outH);
			resolve(true);
		};
		img.onerror = () => resolve(false);
		img.src = params.sourceUrl;
	});

	if (!ok) return false;
	const dataUrl = canvas.toDataURL("image/png");
	const a = document.createElement("a");
	a.href = dataUrl;
	a.download = `${params.fileNameBase || "zhique-export"}.png`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	return true;
}

export interface InterpretedDirective {
	format?: AspectFormat;
	styleId?: string;
	filterId?: string;
	action?: "zoom" | "text" | "split" | "export" | "record";
	summary?: string;
}

/** Parse quick natural-language studio directives for immediate local execution alongside AI chat. */
export function interpretMomoDirective(rawText: string): InterpretedDirective | null {
	const text = rawText.trim().toLowerCase();
	if (!text) return null;

	const result: InterpretedDirective = {};

	if (text.includes("16:9") || text.includes("横屏")) result.format = "16:9";
	else if (text.includes("9:16") || text.includes("竖屏")) result.format = "9:16";
	else if (text.includes("3:4")) result.format = "3:4";
	else if (text.includes("1:1") || text.includes("方")) result.format = "1:1";
	else if (text.includes("4:3")) result.format = "4:3";

	const matchedStyle = STYLE_OPTIONS.find(
		(s) =>
			text.includes(s.label.toLowerCase()) ||
			(s.id === "movie-90s" && (text.includes("胶片") || text.includes("复古"))) ||
			(s.id === "origami-frame" && text.includes("折纸")) ||
			(s.id === "realistic-3d" && (text.includes("3d") || text.includes("立体"))) ||
			(s.id === "clean-flat" && (text.includes("无框") || text.includes("直出"))) ||
			(s.id === "live-sketch" && text.includes("素描")),
	);
	if (matchedStyle) result.styleId = matchedStyle.id;

	const matchedFilter = FILTER_OPTIONS.find(
		(f) =>
			text.includes(f.label.toLowerCase()) ||
			(f.id === "soft-blur" && (text.includes("柔焦") || text.includes("模糊"))) ||
			(f.id === "silver-bw" && (text.includes("黑白") || text.includes("银盐"))) ||
			(f.id === "vivid-night" && (text.includes("星光") || text.includes("高对比"))) ||
			(f.id === "soft-mono" && text.includes("哑光")),
	);
	if (matchedFilter) result.filterId = matchedFilter.id;

	if (text.includes("缩放") || text.includes("放大") || text.includes("聚焦"))
		result.action = "zoom";
	else if (text.includes("字幕") || text.includes("标注") || text.includes("文字"))
		result.action = "text";
	else if (text.includes("分割") || text.includes("剪开")) result.action = "split";
	else if (text.includes("导出")) result.action = "export";
	else if (text.includes("录制") || text.includes("录屏")) result.action = "record";

	const notes: string[] = [];
	if (result.format) notes.push(`画幅 ${result.format}`);
	if (result.styleId) notes.push("已切换画框风格");
	if (result.filterId) notes.push("已切换画面滤镜");
	if (result.action === "zoom") notes.push("已添加聚焦缩放");
	if (result.action === "text") notes.push("已添加字幕标注");
	if (result.action === "split") notes.push("已分割当前片段");

	if (notes.length === 0 && !result.action) return null;
	result.summary = notes.join(" · ") || "已执行工作台指令";
	return result;
}

export interface DemoSnapshot {
	videoClips: MomoVideoClip[];
	audioClips: MomoAudioClip[];
	overlayClips: MomoOverlayClip[];
	styleId: string;
	filterId: string;
	captionText: string;
}

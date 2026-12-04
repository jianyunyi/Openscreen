import { Check, Mic, Plus, Send } from "lucide-react";
import { motion } from "motion/react";
import React, { useState } from "react";
import { PLATFORM_PRESETS, type PlatformId } from "@/lib/export/platformPresets";
import { AiSkillsBar } from "../AiSkillsBar";
import { AI_SAMPLE_PROMPTS } from "./studioData";
import type { AspectFormat, GenerationMode, QualityTier } from "./types";

interface MomoPromptPanelProps {
	mode: GenerationMode;
	onChangeMode: (mode: GenerationMode) => void;
	script: string;
	onChangeScript: (val: string) => void;
	format: AspectFormat;
	onChangeFormat: (fmt: AspectFormat) => void;
	quality: QualityTier;
	onChangeQuality: (q: QualityTier) => void;
	onSubmitPrompt: (overridePrompt?: string) => void;
	onInsertSample: () => void;
	onNotify: (msg: string) => void;
	width?: number;
}

const FORMATS: AspectFormat[] = ["9:16", "3:4", "1:1", "4:3", "16:9"];
const QUALITIES: QualityTier[] = ["720p", "1080p", "4K · 专业版"];
const PLATFORM_LABELS: Record<PlatformId, string> = {
	xiaohongshu: "小红书",
	bilibili: "B站",
	douyin: "抖音",
};

export const MomoPromptPanel: React.FC<MomoPromptPanelProps> = React.memo(
	({
		mode,
		onChangeMode,
		script,
		onChangeScript,
		format,
		onChangeFormat,
		quality,
		onChangeQuality,
		onSubmitPrompt,
		onInsertSample,
		onNotify,
		width = 292,
	}) => {
		const [listening, setListening] = useState(false);

		const handleVoiceSample = () => {
			if (listening) {
				setListening(false);
				return;
			}
			setListening(true);
			onNotify("正在准备示例剪辑指令…");
			window.setTimeout(() => {
				const sample = AI_SAMPLE_PROMPTS[Math.floor(Math.random() * AI_SAMPLE_PROMPTS.length)];
				onChangeScript(sample);
				setListening(false);
			}, 450);
		};

		return (
			<aside
				aria-label="AI 导演与输出设置"
				style={{ width }}
				className="shrink-0 h-full momo-surface rounded-[24px] p-3.5 flex flex-col justify-between gap-3.5 select-none overflow-y-auto"
			>
				{/* Top Segmented Pill matching Image | Make a Video */}
				<div
					className="p-1 rounded-full bg-[#1C1D20] grid grid-cols-2"
					role="tablist"
					aria-label="工作模式"
				>
					{(
						[
							{ id: "ai", label: "AI 对话" },
							{ id: "video", label: "智能成片" },
						] as const
					).map((tab) => {
						const active = mode === tab.id;
						return (
							<button
								key={tab.id}
								type="button"
								role="tab"
								aria-selected={active}
								onClick={() => onChangeMode(tab.id)}
								className={`momo-btn relative h-9 rounded-full text-[12.5px] font-medium flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
									active ? "text-[#F2F4F7]" : "text-[#9A9EA6] hover:text-[#ECEFF2]"
								}`}
							>
								{active && (
									<motion.span
										layoutId="momo-gen-mode-pill"
										transition={{ type: "spring", stiffness: 460, damping: 34 }}
										className="absolute inset-0 rounded-full bg-[#2A2C30]"
									/>
								)}
								{active && (
									<motion.span
										initial={{ scale: 0.5, opacity: 0 }}
										animate={{ scale: 1, opacity: 1 }}
										transition={{ type: "spring", stiffness: 520, damping: 26 }}
										className="relative z-10 w-[17px] h-[17px] rounded-full bg-[#B9E2FA] text-[#090B0E] flex items-center justify-center shrink-0"
									>
										<Check className="w-2.5 h-2.5" strokeWidth={3} />
									</motion.span>
								)}
								<span className="relative z-10">{tab.label}</span>
							</button>
						);
					})}
				</div>

				{/* Skill 栏：视频 / 音频 / 特效能力选择与自定义 */}
				<AiSkillsBar compact onRunSelected={(prompt) => onSubmitPrompt(prompt)} />

				{/* Dot-Matrix Script Prompt Card */}
				<div className="flex-1 min-h-[112px] rounded-[20px] bg-[#1C1D20] p-2.5 flex flex-col justify-between gap-2">
					<div className="flex-1 min-h-0 rounded-[15px] momo-dot-matrix border border-white/[0.04] focus-within:border-[#B9E2FA]/45 transition-colors flex flex-col">
						<textarea
							value={script}
							onChange={(e) => onChangeScript(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.shiftKey) {
									if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
									e.preventDefault();
									onSubmitPrompt();
								}
							}}
							placeholder="在这里输入剪辑需求或 AI 指令…"
							aria-label="AI 剪辑指令输入框"
							className="w-full h-full min-h-[68px] bg-transparent px-3.5 py-2.5 text-[13px] leading-relaxed text-[#ECEFF2] placeholder:text-[#7E828A] focus:outline-none resize-none"
						/>
					</div>

					{/* Prompt Card Action Row: + , Mic , Ice-Blue Send Circle */}
					<div className="flex items-center justify-between px-0.5">
						<div className="flex items-center gap-2">
							<button
								type="button"
								onClick={onInsertSample}
								title="插入示例剪辑提示词"
								aria-label="插入示例提示词"
								className="momo-btn w-[34px] h-[34px] rounded-full bg-[#27292D] hover:bg-[#33363C] text-[#D8DBE0] hover:text-white flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA]"
							>
								<Plus className="w-4 h-4" strokeWidth={1.8} />
							</button>

							<button
								type="button"
								onClick={handleVoiceSample}
								title="填充建议脚本"
								aria-label="填充建议脚本"
								className={`momo-btn w-[34px] h-[34px] rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
									listening
										? "bg-[#B9E2FA] text-[#090B0E]"
										: "bg-[#27292D] hover:bg-[#33363C] text-[#D8DBE0] hover:text-white"
								}`}
							>
								<Mic className="w-3.5 h-3.5" strokeWidth={1.85} />
							</button>
						</div>

						<button
							type="button"
							onClick={() => onSubmitPrompt()}
							title="发送给 AI 导演"
							aria-label="发送给 AI 导演"
							className="momo-sky-btn w-9 h-9 rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
						>
							<Send className="w-4 h-4 -translate-x-[0.5px] translate-y-[0.5px]" strokeWidth={2} />
						</button>
					</div>
				</div>

				{/* Platform Presets Row */}
				<div className="flex flex-col gap-2">
					<span className="text-[13px] font-medium text-[#ECEFF2] px-0.5">平台预设</span>
					<div className="grid grid-cols-3 gap-1.5" role="group" aria-label="平台一键预设">
						{PLATFORM_PRESETS.map((preset) => {
							const active = format === preset.aspectRatio && quality === "1080p";
							return (
								<button
									key={preset.id}
									type="button"
									onClick={() => {
										if (["9:16", "3:4", "1:1", "4:3", "16:9"].includes(preset.aspectRatio)) {
											onChangeFormat(preset.aspectRatio as AspectFormat);
										}
										onChangeQuality("1080p");
										onNotify(
											`已切换为「${PLATFORM_LABELS[preset.id]}」预设（${preset.aspectRatio} · 1080p · 60fps）`,
										);
									}}
									className={`momo-btn relative h-9 rounded-[11px] text-[11.5px] flex items-center justify-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
										active
											? "bg-[#27292D] text-[#F2F4F7] font-medium ring-1 ring-[#B9E2FA]/60"
											: "bg-[#1C1D20] text-[#9A9EA6] hover:bg-[#232529] hover:text-[#ECEFF2]"
									}`}
								>
									<span>{PLATFORM_LABELS[preset.id]}</span>
								</button>
							);
						})}
					</div>
				</div>

				{/* Format Section: 9:16 | 3:4 | 1:1 | 4:3 | 16:9 */}
				<div className="flex flex-col gap-2">
					<span className="text-[13px] font-medium text-[#ECEFF2] px-0.5">画幅比例</span>
					<div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label="输出画幅比例">
						{FORMATS.map((fmt) => {
							const active = format === fmt;
							return (
								<button
									key={fmt}
									type="button"
									role="radio"
									aria-checked={active}
									onClick={() => onChangeFormat(fmt)}
									className={`momo-btn relative h-9 rounded-[11px] font-mono text-[11px] tabular-nums flex items-center justify-center gap-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
										active
											? "bg-[#27292D] text-[#F2F4F7] font-medium ring-1 ring-[#B9E2FA]/60"
											: "bg-[#1C1D20] text-[#9A9EA6] hover:bg-[#232529] hover:text-[#ECEFF2]"
									}`}
								>
									<span>{fmt}</span>
								</button>
							);
						})}
					</div>
				</div>

				{/* Quality Section: 720p | 1080p | ✓ 4K · 专业版 */}
				<div className="flex flex-col gap-2">
					<span className="text-[13px] font-medium text-[#ECEFF2] px-0.5">导出画质</span>
					<div
						className="p-1 rounded-full bg-[#1C1D20] flex items-center justify-between gap-0.5"
						role="radiogroup"
						aria-label="导出分辨率预设"
					>
						{QUALITIES.map((q) => {
							const active = quality === q;
							return (
								<button
									key={q}
									type="button"
									role="radio"
									aria-checked={active}
									onClick={() => onChangeQuality(q)}
									className={`momo-btn relative h-[34px] rounded-full text-[11.5px] font-medium flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
										q === "4K · 专业版" ? "px-3 flex-1" : "px-2.5"
									} ${active ? "text-[#F2F4F7]" : "text-[#9A9EA6] hover:text-[#ECEFF2]"}`}
								>
									{active && (
										<motion.span
											layoutId="momo-quality-pill"
											transition={{ type: "spring", stiffness: 460, damping: 34 }}
											className="absolute inset-0 rounded-full bg-[#2A2C30]"
										/>
									)}
									{active && (
										<motion.span
											initial={{ scale: 0.5, opacity: 0 }}
											animate={{ scale: 1, opacity: 1 }}
											transition={{ type: "spring", stiffness: 520, damping: 26 }}
											className="relative z-10 w-4 h-4 rounded-full bg-[#B9E2FA] text-[#090B0E] flex items-center justify-center shrink-0"
										>
											<Check className="w-2.5 h-2.5" strokeWidth={3} />
										</motion.span>
									)}
									<span className="relative z-10">{q}</span>
								</button>
							);
						})}
					</div>
				</div>
			</aside>
		);
	},
);

MomoPromptPanel.displayName = "MomoPromptPanel";

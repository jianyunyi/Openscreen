import {
	ArrowLeft,
	Bookmark,
	Check,
	ChevronDown,
	Crosshair,
	FolderOpen,
	FolderPlus,
	Keyboard,
	Layers,
	MousePointer2,
	PanelRight,
	Plus,
	Save,
	Scissors,
	Share2,
	SlidersHorizontal,
	Type,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import React, { useEffect, useRef, useState } from "react";
import type { AiEditionProjectSummary } from "@/native/contracts";
import type { CanvasTool } from "./types";

export type InspectorFacetShortcut = "effects" | "layout" | "transcript" | "cursor";

interface MomoTopBarProps {
	projectName: string;
	projects: AiEditionProjectSummary[];
	activeProjectId: string | null;
	onSelectProject: (id: string) => void;
	onNewProject: () => void;
	onOpenProjectModal: () => void;
	onSaveProject: () => void;
	onRenameProject: (name: string) => void;
	onBackHome: () => void;
	activeTool: CanvasTool;
	onSelectTool: (tool: CanvasTool) => void;
	textOverlayVisible: boolean;
	onToggleTextOverlay: () => void;
	textCaption: string;
	onChangeTextCaption: (text: string) => void;
	onAddTextOverlay: () => void;
	onAddZoomRegion: () => void;
	onSplitAtPlayhead: () => void;
	onToggleInspector: () => void;
	onOpenInspectorFacet: (facet: InspectorFacetShortcut) => void;
	inspectorOpen: boolean;
	bookmarkedTimes: number[];
	currentTime: number;
	onToggleBookmark: () => void;
	chatOpen: boolean;
	onToggleChat: () => void;
	toggleChatAriaLabel: string;
	onOpenExport: () => void;
	onOpenProviders: () => void;
	onOpenShortcuts: () => void;
	onNotify: (msg: string) => void;
}

export const MomoTopBar: React.FC<MomoTopBarProps> = React.memo(
	({
		projectName,
		projects,
		activeProjectId,
		onSelectProject,
		onNewProject,
		onOpenProjectModal,
		onSaveProject,
		onRenameProject,
		onBackHome,
		activeTool,
		onSelectTool,
		textOverlayVisible,
		onToggleTextOverlay,
		textCaption,
		onChangeTextCaption,
		onAddTextOverlay,
		onAddZoomRegion,
		onSplitAtPlayhead,
		onToggleInspector,
		onOpenInspectorFacet,
		inspectorOpen,
		bookmarkedTimes,
		currentTime,
		onToggleBookmark,
		chatOpen,
		onToggleChat,
		toggleChatAriaLabel,
		onOpenExport,
		onOpenProviders,
		onOpenShortcuts,
	}) => {
		const [projectMenuOpen, setProjectMenuOpen] = useState(false);
		const [shareOpen, setShareOpen] = useState(false);
		const [toolMenu, setToolMenu] = useState<"select" | "text" | "layers" | null>(null);
		const [draftName, setDraftName] = useState(projectName);

		const projectRef = useRef<HTMLDivElement>(null);
		const toolRef = useRef<HTMLDivElement>(null);
		const shareRef = useRef<HTMLDivElement>(null);

		useEffect(() => {
			setDraftName(projectName);
		}, [projectName]);

		useEffect(() => {
			const handleOutside = (e: MouseEvent) => {
				if (projectRef.current && !projectRef.current.contains(e.target as Node)) {
					setProjectMenuOpen(false);
				}
				if (toolRef.current && !toolRef.current.contains(e.target as Node)) {
					setToolMenu(null);
				}
				if (shareRef.current && !shareRef.current.contains(e.target as Node)) {
					setShareOpen(false);
				}
			};
			const handleEsc = (e: KeyboardEvent) => {
				if (e.key === "Escape") {
					setProjectMenuOpen(false);
					setToolMenu(null);
					setShareOpen(false);
				}
			};
			document.addEventListener("mousedown", handleOutside);
			document.addEventListener("keydown", handleEsc);
			return () => {
				document.removeEventListener("mousedown", handleOutside);
				document.removeEventListener("keydown", handleEsc);
			};
		}, []);

		const isBookmarkedHere = bookmarkedTimes.some(
			(t) => Math.abs(t - Math.round(currentTime)) <= 1,
		);
		const needsWinControlsPad =
			typeof window !== "undefined" &&
			Boolean(window.electronAPI) &&
			typeof navigator !== "undefined" &&
			!/mac/i.test(navigator.platform);

		return (
			<header
				className={`h-[54px] shrink-0 pl-0.5 flex items-center justify-between gap-4 bg-black select-none z-20 [-webkit-app-region:drag] ${
					needsWinControlsPad ? "pr-[148px]" : "pr-0.5"
				}`}
			>
				{/* Left: Back Arrow Circle + Project Dropdown */}
				<div
					className="flex items-center gap-3 min-w-0 [-webkit-app-region:no-drag]"
					ref={projectRef}
				>
					<button
						type="button"
						onClick={onBackHome}
						aria-label="打开工程列表"
						className="momo-btn w-9 h-9 rounded-full bg-[#18191C] hover:bg-[#23252A] border border-white/[0.06] flex items-center justify-center text-[#D4D7DD] hover:text-white shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA]"
					>
						<ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
					</button>

					<div className="relative">
						<button
							type="button"
							onClick={() => setProjectMenuOpen((v) => !v)}
							className="momo-btn h-9 px-2.5 rounded-full hover:bg-[#141517] flex items-center gap-2 text-[14.5px] font-medium text-[#ECEFF2] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA]"
						>
							<span className="truncate max-w-[180px]">{projectName}</span>
							<ChevronDown
								className={`w-4 h-4 text-[#8E9299] transition-transform duration-200 ${
									projectMenuOpen ? "rotate-180 text-[#B9E2FA]" : ""
								}`}
								strokeWidth={1.75}
							/>
						</button>

						<AnimatePresence>
							{projectMenuOpen && (
								<motion.div
									initial={{ opacity: 0, y: -6, scale: 0.96 }}
									animate={{ opacity: 1, y: 0, scale: 1 }}
									exit={{ opacity: 0, y: -6, scale: 0.96 }}
									transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
									className="absolute left-0 mt-2 w-64 p-3 rounded-[20px] bg-[#18191C] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.85)] z-50"
								>
									<div className="mb-2.5">
										<label
											htmlFor="rename-proj"
											className="block text-[11px] text-[#8E9299] mb-1.5 px-1"
										>
											重命名当前工程
										</label>
										<input
											id="rename-proj"
											type="text"
											value={draftName}
											onChange={(e) => setDraftName(e.target.value)}
											onBlur={() => {
												if (draftName.trim()) onRenameProject(draftName.trim());
											}}
											onKeyDown={(e) => {
												if (e.key === "Enter" && draftName.trim()) {
													if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
													onRenameProject(draftName.trim());
													setProjectMenuOpen(false);
												}
											}}
											className="w-full h-[34px] px-3 rounded-full bg-[#0E0F11] border border-white/[0.08] focus:border-[#B9E2FA]/60 text-[12.5px] text-[#ECEFF2] focus:outline-none"
										/>
									</div>

									<div className="pt-2 border-t border-white/[0.06] flex flex-col gap-1 mb-2">
										<button
											type="button"
											onClick={() => {
												setProjectMenuOpen(false);
												onNewProject();
											}}
											className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center gap-2 text-[#D4D7DD] hover:bg-[#202226] hover:text-white"
										>
											<FolderPlus className="w-3.5 h-3.5 text-[#B9E2FA]" />
											<span>新建工程</span>
										</button>
										<button
											type="button"
											onClick={() => {
												setProjectMenuOpen(false);
												onOpenProjectModal();
											}}
											className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center gap-2 text-[#D4D7DD] hover:bg-[#202226] hover:text-white"
										>
											<FolderOpen className="w-3.5 h-3.5 text-[#B9E2FA]" />
											<span>打开工程库…</span>
										</button>
										<button
											type="button"
											onClick={() => {
												setProjectMenuOpen(false);
												onSaveProject();
											}}
											className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center gap-2 text-[#D4D7DD] hover:bg-[#202226] hover:text-white"
										>
											<Save className="w-3.5 h-3.5 text-[#B9E2FA]" />
											<span>保存工程 (Ctrl+S)</span>
										</button>
									</div>

									{projects.length > 0 && (
										<div className="pt-2 border-t border-white/[0.06] flex flex-col gap-1 max-h-44 overflow-y-auto">
											{projects.slice(0, 6).map((p) => {
												const active = p.id === activeProjectId;
												return (
													<button
														key={p.id}
														type="button"
														onClick={() => {
															onSelectProject(p.id);
															setProjectMenuOpen(false);
														}}
														className={`momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center justify-between ${
															active
																? "bg-[#26282C] text-white"
																: "text-[#A0A4AC] hover:bg-[#202226] hover:text-white"
														}`}
													>
														<span className="truncate">{p.title}</span>
														{active && (
															<span className="w-4 h-4 rounded-full bg-[#B9E2FA] text-[#090B0E] flex items-center justify-center shrink-0">
																<Check className="w-2.5 h-2.5" strokeWidth={3} />
															</span>
														)}
													</button>
												);
											})}
										</div>
									)}
								</motion.div>
							)}
						</AnimatePresence>
					</div>
				</div>

				{/* Center: 4 Minimal Canvas Tools matching MOMO screenshot */}
				<div
					className="flex items-center gap-2 [-webkit-app-region:no-drag]"
					role="toolbar"
					aria-label="画布快捷工具"
					ref={toolRef}
				>
					{/* Select / Zoom / Split tool menu */}
					<div className="relative">
						<button
							type="button"
							onClick={() => {
								onSelectTool("select");
								setToolMenu((m) => (m === "select" ? null : "select"));
							}}
							title="选择、缩放与分割工具"
							aria-expanded={toolMenu === "select"}
							className={`momo-btn h-[34px] px-2.5 rounded-full flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
								activeTool === "select" || toolMenu === "select"
									? "bg-[#1D1F23] text-[#F2F4F7]"
									: "text-[#A4A8B0] hover:text-white hover:bg-[#141517]"
							}`}
						>
							<MousePointer2 className="w-[15px] h-[15px]" strokeWidth={1.7} />
							<ChevronDown
								className={`w-3 h-3 opacity-65 transition-transform duration-150 ${
									toolMenu === "select" ? "rotate-180 text-[#B9E2FA]" : ""
								}`}
							/>
						</button>

						<AnimatePresence>
							{toolMenu === "select" && (
								<motion.div
									initial={{ opacity: 0, y: -6, scale: 0.96 }}
									animate={{ opacity: 1, y: 0, scale: 1 }}
									exit={{ opacity: 0, y: -6, scale: 0.96 }}
									transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
									className="absolute left-0 mt-2 w-56 p-2 rounded-[20px] bg-[#18191C] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.85)] z-50 flex flex-col gap-1"
								>
									<button
										type="button"
										onClick={() => {
											onSelectTool("select");
											setToolMenu(null);
										}}
										className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center gap-2 text-[#ECEFF2] hover:bg-[#23252A]"
									>
										<MousePointer2 className="w-3.5 h-3.5 text-[#B9E2FA]" />
										<span>默认选择指针</span>
									</button>
									<button
										type="button"
										onClick={() => {
											onAddZoomRegion();
											setToolMenu(null);
										}}
										className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center gap-2 text-[#D4D7DD] hover:bg-[#23252A] hover:text-white"
									>
										<Crosshair className="w-3.5 h-3.5 text-[#B9E2FA]" />
										<span>添加聚焦缩放 (Z)</span>
									</button>
									<button
										type="button"
										onClick={() => {
											onSplitAtPlayhead();
											setToolMenu(null);
										}}
										className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center gap-2 text-[#D4D7DD] hover:bg-[#23252A] hover:text-white"
									>
										<Scissors className="w-3.5 h-3.5 text-[#B9E2FA]" />
										<span>在播放头分割片段 (S)</span>
									</button>
								</motion.div>
							)}
						</AnimatePresence>
					</div>

					{/* Text & Caption tool menu */}
					<div className="relative">
						<button
							type="button"
							onClick={() => {
								onSelectTool("text");
								setToolMenu((m) => (m === "text" ? null : "text"));
							}}
							title="字幕与文字标注工具"
							aria-expanded={toolMenu === "text"}
							className={`momo-btn h-[34px] px-2.5 rounded-full flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
								textOverlayVisible || activeTool === "text" || toolMenu === "text"
									? "bg-[#1D1F23] text-[#B9E2FA]"
									: "text-[#A4A8B0] hover:text-white hover:bg-[#141517]"
							}`}
						>
							<Type className="w-[15px] h-[15px]" strokeWidth={1.75} />
							<ChevronDown
								className={`w-3 h-3 opacity-65 transition-transform duration-150 ${
									toolMenu === "text" ? "rotate-180 text-[#B9E2FA]" : ""
								}`}
							/>
						</button>

						<AnimatePresence>
							{toolMenu === "text" && (
								<motion.div
									initial={{ opacity: 0, y: -6, scale: 0.96 }}
									animate={{ opacity: 1, y: 0, scale: 1 }}
									exit={{ opacity: 0, y: -6, scale: 0.96 }}
									transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
									className="absolute left-0 mt-2 w-64 p-3 rounded-[20px] bg-[#18191C] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.85)] z-50 flex flex-col gap-2"
								>
									<label htmlFor="momo-caption-input" className="text-[11px] text-[#8E9299] px-1">
										画布字幕内容
									</label>
									<input
										id="momo-caption-input"
										type="text"
										value={textCaption}
										onChange={(e) => onChangeTextCaption(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Enter") {
												if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
												setToolMenu(null);
											}
										}}
										placeholder="输入画面字幕或标题…"
										className="w-full h-[34px] px-3 rounded-full bg-[#0E0F11] border border-white/[0.08] focus:border-[#B9E2FA]/60 text-[12.5px] text-[#ECEFF2] focus:outline-none"
									/>
									<button
										type="button"
										onClick={() => {
											onToggleTextOverlay();
										}}
										className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center justify-between text-[#D4D7DD] hover:bg-[#23252A] hover:text-white"
									>
										<span>显示画面字幕预览</span>
										<span
											className={`w-4 h-4 rounded-full flex items-center justify-center ${
												textOverlayVisible
													? "bg-[#B9E2FA] text-[#090B0E]"
													: "bg-[#26282C] text-transparent"
											}`}
										>
											<Check className="w-2.5 h-2.5" strokeWidth={3} />
										</span>
									</button>
									<button
										type="button"
										onClick={() => {
											onAddTextOverlay();
											setToolMenu(null);
										}}
										className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center gap-2 text-[#D4D7DD] hover:bg-[#23252A] hover:text-white"
									>
										<Plus className="w-3.5 h-3.5 text-[#B9E2FA]" />
										<span>插入字幕标注至时间轴 (T)</span>
									</button>
								</motion.div>
							)}
						</AnimatePresence>
					</div>

					{/* Layers & Inspector facet menu */}
					<div className="relative">
						<button
							type="button"
							onClick={() => {
								onSelectTool("layers");
								setToolMenu((m) => (m === "layers" ? null : "layers"));
							}}
							title="详细参数检查器 (背景 / 布局 / 音频 / 光标)"
							aria-expanded={toolMenu === "layers"}
							className={`momo-btn h-[34px] px-2.5 rounded-full flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
								inspectorOpen || activeTool === "layers" || toolMenu === "layers"
									? "bg-[#1D1F23] text-[#B9E2FA]"
									: "text-[#A4A8B0] hover:text-white hover:bg-[#141517]"
							}`}
						>
							<Layers className="w-[15px] h-[15px]" strokeWidth={1.7} />
							<ChevronDown
								className={`w-3 h-3 opacity-65 transition-transform duration-150 ${
									toolMenu === "layers" ? "rotate-180 text-[#B9E2FA]" : ""
								}`}
							/>
						</button>

						<AnimatePresence>
							{toolMenu === "layers" && (
								<motion.div
									initial={{ opacity: 0, y: -6, scale: 0.96 }}
									animate={{ opacity: 1, y: 0, scale: 1 }}
									exit={{ opacity: 0, y: -6, scale: 0.96 }}
									transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
									className="absolute left-0 mt-2 w-56 p-2 rounded-[20px] bg-[#18191C] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.85)] z-50 flex flex-col gap-1"
								>
									<button
										type="button"
										onClick={() => {
											onToggleInspector();
											setToolMenu(null);
										}}
										className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12.5px] flex items-center justify-between text-[#ECEFF2] hover:bg-[#23252A]"
									>
										<span className="flex items-center gap-2">
											<SlidersHorizontal className="w-3.5 h-3.5 text-[#B9E2FA]" />
											<span>{inspectorOpen ? "收起属性检查器" : "展开属性检查器"}</span>
										</span>
									</button>
									<div className="h-px bg-white/[0.06] my-0.5" />
									{(
										[
											{ id: "effects", label: "背景与画框细节" },
											{ id: "layout", label: "布局与摄像头画中画" },
											{ id: "transcript", label: "智能字幕与文案" },
											{ id: "cursor", label: "光标缩放与点击音效" },
										] as const
									).map((item) => (
										<button
											key={item.id}
											type="button"
											onClick={() => {
												onOpenInspectorFacet(item.id);
												setToolMenu(null);
											}}
											className="momo-btn w-full px-3 py-2 rounded-full text-left text-[12px] text-[#B8BCC4] hover:bg-[#23252A] hover:text-white"
										>
											{item.label}
										</button>
									))}
								</motion.div>
							)}
						</AnimatePresence>
					</div>

					<button
						type="button"
						onClick={onToggleBookmark}
						title="标记当前时间点 (Ctrl+B)"
						className={`momo-btn w-[34px] h-[34px] rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
							isBookmarkedHere
								? "bg-[#1D1F23] text-[#B9E2FA]"
								: "text-[#A4A8B0] hover:text-white hover:bg-[#141517]"
						}`}
					>
						<Bookmark
							className={`w-[15px] h-[15px] ${isBookmarkedHere ? "fill-current" : ""}`}
							strokeWidth={1.7}
						/>
					</button>
				</div>

				{/* Right: AI Panel Toggle + Quick Actions Circle + Ice-Sky-Blue Export Pill */}
				<div
					className="flex items-center gap-2.5 shrink-0 [-webkit-app-region:no-drag]"
					ref={shareRef}
				>
					<button
						type="button"
						onClick={onToggleChat}
						aria-label={toggleChatAriaLabel}
						aria-pressed={chatOpen}
						title="切换 AI 对话导演面板"
						className={`momo-btn w-9 h-9 rounded-full border border-white/[0.06] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
							chatOpen
								? "bg-[#26282C] text-[#B9E2FA]"
								: "bg-[#18191C] hover:bg-[#24262B] text-[#D4D7DD] hover:text-white"
						}`}
					>
						<PanelRight className="w-4 h-4" strokeWidth={1.75} />
					</button>

					<div className="relative">
						<button
							type="button"
							onClick={() => setShareOpen((v) => !v)}
							aria-label="模型与工作区设置"
							className="momo-btn w-9 h-9 rounded-full bg-[#18191C] hover:bg-[#24262B] border border-white/[0.06] flex items-center justify-center text-[#D4D7DD] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA]"
						>
							<Share2 className="w-4 h-4" strokeWidth={1.75} />
						</button>

						<AnimatePresence>
							{shareOpen && (
								<motion.div
									initial={{ opacity: 0, y: -6, scale: 0.96 }}
									animate={{ opacity: 1, y: 0, scale: 1 }}
									exit={{ opacity: 0, y: -6, scale: 0.96 }}
									transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
									className="absolute right-0 mt-2 w-64 p-3.5 rounded-[20px] bg-[#18191C] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.85)] z-50"
								>
									<div className="text-[12.5px] font-medium text-[#ECEFF2] mb-1">
										AI 服务与导出配置
									</div>
									<p className="text-[11.5px] text-[#8E9299] mb-3">
										配置多个模型预设、端点密钥或导出工程成片。
									</p>
									<div className="flex flex-col gap-1.5">
										<button
											type="button"
											onClick={() => {
												setShareOpen(false);
												onOpenProviders();
											}}
											className="momo-btn w-full h-9 rounded-full bg-[#26282C] hover:bg-[#31343A] text-[12px] font-medium text-[#ECEFF2] flex items-center justify-center gap-1.5"
										>
											<span>打开模型与配置预设</span>
										</button>
										<button
											type="button"
											onClick={() => {
												setShareOpen(false);
												onOpenShortcuts();
											}}
											className="momo-btn w-full h-9 rounded-full bg-[#202226] hover:bg-[#2B2D33] text-[12px] font-medium text-[#B8BCC4] hover:text-white flex items-center justify-center gap-1.5"
										>
											<Keyboard className="w-3.5 h-3.5 text-[#B9E2FA]" />
											<span>快捷键设置 (?)</span>
										</button>
									</div>
								</motion.div>
							)}
						</AnimatePresence>
					</div>

					<button
						type="button"
						onClick={onOpenExport}
						className="momo-sky-btn h-9 px-7 rounded-full text-[13.5px] font-semibold whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
					>
						导出
					</button>
				</div>
			</header>
		);
	},
);

MomoTopBar.displayName = "MomoTopBar";

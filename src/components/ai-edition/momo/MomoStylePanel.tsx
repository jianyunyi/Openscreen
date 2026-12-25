import { Check, ImagePlus, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { motion } from "motion/react";
import React, { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
	type BuiltInStyleTemplate,
	getBuiltInStyleTemplates,
} from "@/lib/ai-edition/builtinTemplates";
import {
	GUOFENG_INK_OUTLINE_ID,
	GUOFENG_PAPER_TEXTURE_ID,
	type GuofengEffectId,
} from "@/lib/ai-edition/guofengEffects";
import { wallpaperStyle } from "@/lib/wallpaper";
import { isSupportedBackgroundImage } from "../RightPanes";
import { ResilientImage } from "./ResilientImage";
import { FILTER_OPTIONS, MOMO_ASSETS, STYLE_OPTIONS } from "./studioData";

interface MomoStylePanelProps {
	selectedStyleId: string;
	onSelectStyle: (styleId: string) => void;
	selectedFilterId: string;
	onSelectFilter: (filterId: string) => void;
	previewThumbnail?: string;
	wallpaper?: string;
	onChangeWallpaper?: (wallpaper: string) => void;
	onApplyTemplate?: (tpl: BuiltInStyleTemplate) => void;
	onApplyGuofengEffect?: (effectId: GuofengEffectId, label: string) => void;
	onAddSeal?: () => void;
	onClearGuofeng?: () => void;
	collapsed?: boolean;
	onToggleCollapse?: () => void;
}

export const MomoStylePanel: React.FC<MomoStylePanelProps> = React.memo(
	({
		selectedStyleId,
		onSelectStyle,
		selectedFilterId,
		onSelectFilter,
		previewThumbnail,
		wallpaper = "#0F1115",
		onChangeWallpaper,
		onApplyTemplate,
		onApplyGuofengEffect,
		onAddSeal,
		onClearGuofeng,
		collapsed = false,
		onToggleCollapse,
	}) => {
		const [searchQuery, setSearchQuery] = useState("");
		const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
		const [activeEffectId, setActiveEffectId] = useState<string | null>(null);
		const coverInputRef = useRef<HTMLInputElement | null>(null);
		const builtInTemplates = useMemo(() => getBuiltInStyleTemplates(), []);
		const q = searchQuery.trim().toLowerCase();

		const filteredStyles = useMemo(
			() => (!q ? STYLE_OPTIONS : STYLE_OPTIONS.filter((s) => s.label.toLowerCase().includes(q))),
			[q],
		);

		const filteredFilters = useMemo(
			() => (!q ? FILTER_OPTIONS : FILTER_OPTIONS.filter((f) => f.label.toLowerCase().includes(q))),
			[q],
		);

		if (collapsed) {
			return (
				<aside
					aria-label="画框风格与滤镜（已收起）"
					className="w-11 shrink-0 h-full momo-surface rounded-[24px] py-3 flex flex-col items-center gap-3 select-none"
				>
					<button
						type="button"
						onClick={onToggleCollapse}
						title="展开风格侧边栏"
						aria-label="展开风格侧边栏"
						className="momo-btn w-8 h-8 rounded-full bg-[#222428] hover:bg-[#2F3238] text-[#ECEFF2] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA]"
					>
						<PanelLeftOpen className="w-4 h-4" strokeWidth={1.8} />
					</button>
					<span
						className="text-[11.5px] text-[#9DA1A8] tracking-widest"
						style={{ writingMode: "vertical-rl" }}
					>
						风格与模板
					</span>
				</aside>
			);
		}

		return (
			<aside
				aria-label="画框风格与滤镜"
				className="w-[184px] lg:w-[212px] xl:w-[232px] shrink-0 h-full momo-surface rounded-[24px] p-2.5 xl:p-3.5 flex flex-col justify-between gap-3 xl:gap-4 overflow-y-auto overflow-x-hidden select-none"
			>
				<div className="flex flex-col gap-3 xl:gap-4">
					{/* Search Pill + Collapse Toggle */}
					<div className="flex items-center gap-1.5">
						<div className="relative flex-1 min-w-0">
							<Search
								className="w-3.5 h-3.5 text-[#7C8088] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
								strokeWidth={1.8}
							/>
							<input
								type="search"
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								placeholder="搜索风格"
								aria-label="搜索风格与滤镜"
								className="w-full h-9 pl-8 pr-2.5 rounded-full bg-[#222428] border border-transparent focus:border-[#B9E2FA]/45 text-[12px] xl:text-[12.5px] text-[#ECEFF2] placeholder:text-[#7D8188] focus:outline-none transition-colors"
							/>
						</div>
						{onToggleCollapse && (
							<button
								type="button"
								onClick={onToggleCollapse}
								title="收起风格侧边栏"
								aria-label="收起风格侧边栏"
								className="momo-btn w-9 h-9 shrink-0 rounded-full bg-[#222428] hover:bg-[#2F3238] text-[#9DA1A8] hover:text-[#ECEFF2] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA]"
							>
								<PanelLeftClose className="w-4 h-4" strokeWidth={1.8} />
							</button>
						)}
					</div>

					{/* Style List */}
					<div className="flex flex-col gap-2">
						<h2 className="text-[13px] font-medium text-[#ECEFF2] px-1">画框风格</h2>
						<div className="flex flex-col gap-0.5" role="radiogroup" aria-label="画框视觉风格">
							{filteredStyles.map((style) => {
								const active = style.id === selectedStyleId;
								return (
									<button
										key={style.id}
										type="button"
										role="radio"
										aria-checked={active}
										onClick={() => onSelectStyle(style.id)}
										className={`momo-btn relative h-[34px] xl:h-[38px] px-2.5 xl:px-3 rounded-full flex items-center justify-between text-left text-[12px] xl:text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
											active
												? "text-[#F4F6F8] font-medium"
												: "text-[#9DA1A8] hover:text-[#ECEFF2] hover:bg-[#1D1F23]"
										}`}
									>
										{active && (
											<motion.span
												layoutId="momo-style-active-pill"
												transition={{ type: "spring", stiffness: 450, damping: 34 }}
												className="absolute inset-0 rounded-full bg-[#282A2F]"
											/>
										)}
										<span className="relative z-10 truncate pr-2">{style.label}</span>
										{active && (
											<motion.span
												initial={{ scale: 0.5, opacity: 0 }}
												animate={{ scale: 1, opacity: 1 }}
												transition={{ type: "spring", stiffness: 520, damping: 26 }}
												className="relative z-10 w-[18px] h-[18px] rounded-full bg-[#B9E2FA] text-[#090B0E] flex items-center justify-center shrink-0"
											>
												<Check className="w-2.5 h-2.5" strokeWidth={3} />
											</motion.span>
										)}
									</button>
								);
							})}
							{filteredStyles.length === 0 && (
								<p className="text-[12px] text-[#6B6F77] px-2 py-2">无匹配风格</p>
							)}
						</div>
					</div>
				</div>

				{/* Filters 2x2 Grid */}
				<div className="flex flex-col gap-2.5 pt-1">
					<h2 className="text-[13px] font-medium text-[#ECEFF2] px-1">画面滤镜</h2>
					<div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="画面色彩滤镜">
						{filteredFilters.map((filter) => {
							const active = filter.id === selectedFilterId;
							return (
								<button
									key={filter.id}
									type="button"
									role="radio"
									aria-checked={active}
									onClick={() => onSelectFilter(filter.id)}
									title={filter.label}
									className={`momo-btn group relative aspect-[4/3] rounded-[14px] overflow-hidden bg-[#1D1F23] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
										active ? "border-[#B9E2FA]/60" : "border-white/[0.06] hover:border-white/25"
									}`}
								>
									<ResilientImage
										src={previewThumbnail || MOMO_ASSETS.knittedHero}
										alt={filter.label}
										style={{ filter: filter.thumbFilter }}
										className="w-full h-full object-cover group-hover:scale-[1.08] transition-transform duration-300 ease-out"
									/>

									{active && (
										<motion.div
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											transition={{ duration: 0.18 }}
											className="absolute inset-0 bg-black/22 flex items-center justify-center"
										>
											<motion.span
												initial={{ scale: 0.55 }}
												animate={{ scale: 1 }}
												transition={{ type: "spring", stiffness: 520, damping: 26 }}
												className="w-5 h-5 rounded-full bg-[#B9E2FA] text-[#090B0E] flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.45)]"
											>
												<Check className="w-3 h-3" strokeWidth={3} />
											</motion.span>
										</motion.div>
									)}
								</button>
							);
						})}
					</div>
				</div>

				{/* Custom Cover Background Upload Section */}
				{onChangeWallpaper && (
					<div className="flex flex-col gap-2 pt-1 border-t border-white/[0.06]">
						<div className="flex items-center justify-between px-1">
							<h2 className="text-[13px] font-medium text-[#ECEFF2]">自定义封面背景</h2>
							{wallpaper && wallpaper !== "#0F1115" && wallpaper !== "#000000" && (
								<button
									type="button"
									onClick={() => onChangeWallpaper("#0F1115")}
									title="清除背景图，使用纯黑底色"
									className="text-[11px] text-[#9A9EA6] hover:text-white flex items-center gap-0.5"
								>
									<X className="w-3 h-3" />
									<span>纯黑</span>
								</button>
							)}
						</div>

						<div className="flex items-center gap-2">
							<div
								aria-label="当前封面背景预览"
								style={wallpaperStyle(wallpaper)}
								className="w-12 h-9 rounded-[10px] border border-white/[0.1] bg-[#101215] shrink-0 overflow-hidden"
							/>
							<button
								type="button"
								onClick={() => coverInputRef.current?.click()}
								className="momo-btn flex-1 h-9 rounded-[12px] bg-[#24262B] hover:bg-[#2F3238] border border-white/[0.08] text-[12px] font-medium text-[#ECEFF2] flex items-center justify-center gap-1.5"
							>
								<ImagePlus className="w-3.5 h-3.5 text-[#B9E2FA]" />
								<span>上传封面图</span>
							</button>
						</div>

						<input
							ref={coverInputRef}
							type="file"
							accept="image/png,image/jpeg,image/webp,image/gif"
							className="hidden"
							onChange={(e) => {
								const file = e.target.files?.[0];
								e.target.value = "";
								if (!file) return;
								if (!isSupportedBackgroundImage(file.type, file.name)) {
									toast.error("请选择 PNG、JPG、WebP 或 GIF 图片作为封面背景");
									return;
								}
								const reader = new FileReader();
								reader.onload = () => {
									const dataUrl = typeof reader.result === "string" ? reader.result : "";
									if (!dataUrl) {
										toast.error("封面图片读取失败，请重试");
										return;
									}
									onChangeWallpaper(dataUrl);
									toast.success("已将上传封面设为画布背景图");
								};
								reader.onerror = () => toast.error("封面图片读取失败，请重试");
								reader.readAsDataURL(file);
							}}
						/>
					</div>
				)}

				{/* Built-in Templates (M2.2) */}
				<div className="flex flex-col gap-2 pt-1 border-t border-white/[0.06]">
					<h2 className="text-[13px] font-medium text-[#ECEFF2] px-1">内置模板</h2>
					<div className="grid grid-cols-2 gap-1.5">
						{builtInTemplates.map((tpl) => {
							const active = activeTemplateId === tpl.id;
							return (
								<button
									key={tpl.id}
									type="button"
									onClick={() => {
										setActiveTemplateId(tpl.id);
										onApplyTemplate?.(tpl);
									}}
									className={`momo-btn h-8 px-2.5 rounded-[10px] text-[11.5px] flex items-center justify-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
										active
											? "bg-[#27292D] text-[#F2F4F7] font-medium ring-1 ring-[#B9E2FA]/60"
											: "bg-[#1C1D20] text-[#9A9EA6] hover:bg-[#232529] hover:text-[#ECEFF2]"
									}`}
								>
									{tpl.nameZh}
								</button>
							);
						})}
					</div>
				</div>

				{/* Guofeng Effects (M2.3) */}
				<div className="flex flex-col gap-2 pt-1 border-t border-white/[0.06]">
					<div className="flex items-center justify-between px-1">
						<h2 className="text-[13px] font-medium text-[#ECEFF2]">国风效果</h2>
						{activeEffectId && (
							<button
								type="button"
								onClick={() => {
									setActiveEffectId(null);
									onClearGuofeng?.();
								}}
								className="text-[11px] text-[#9A9EA6] hover:text-white"
							>
								关闭
							</button>
						)}
					</div>
					<div className="grid grid-cols-3 gap-1.5">
						<button
							type="button"
							onClick={() => {
								setActiveEffectId(GUOFENG_INK_OUTLINE_ID);
								onApplyGuofengEffect?.(GUOFENG_INK_OUTLINE_ID, "水墨描边");
							}}
							className={`momo-btn h-8 px-1.5 rounded-[10px] text-[11px] flex items-center justify-center truncate ${
								activeEffectId === GUOFENG_INK_OUTLINE_ID
									? "bg-[#27292D] text-[#F2F4F7] font-medium ring-1 ring-[#B9E2FA]/60"
									: "bg-[#1C1D20] text-[#9A9EA6] hover:bg-[#232529] hover:text-[#ECEFF2]"
							}`}
						>
							水墨描边
						</button>
						<button
							type="button"
							onClick={() => {
								setActiveEffectId(GUOFENG_PAPER_TEXTURE_ID);
								onApplyGuofengEffect?.(GUOFENG_PAPER_TEXTURE_ID, "纸张纹理");
							}}
							className={`momo-btn h-8 px-1.5 rounded-[10px] text-[11px] flex items-center justify-center truncate ${
								activeEffectId === GUOFENG_PAPER_TEXTURE_ID
									? "bg-[#27292D] text-[#F2F4F7] font-medium ring-1 ring-[#B9E2FA]/60"
									: "bg-[#1C1D20] text-[#9A9EA6] hover:bg-[#232529] hover:text-[#ECEFF2]"
							}`}
						>
							纸张纹理
						</button>
						<button
							type="button"
							onClick={() => {
								setActiveEffectId("seal");
								onAddSeal?.();
							}}
							className={`momo-btn h-8 px-1.5 rounded-[10px] text-[11px] flex items-center justify-center truncate ${
								activeEffectId === "seal"
									? "bg-[#27292D] text-[#F2F4F7] font-medium ring-1 ring-[#B9E2FA]/60"
									: "bg-[#1C1D20] text-[#9A9EA6] hover:bg-[#232529] hover:text-[#ECEFF2]"
							}`}
						>
							朱文印章
						</button>
					</div>
				</div>
			</aside>
		);
	},
);

MomoStylePanel.displayName = "MomoStylePanel";

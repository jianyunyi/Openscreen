import { Check, Search } from "lucide-react";
import { motion } from "motion/react";
import React, { useMemo, useState } from "react";
import { ResilientImage } from "./ResilientImage";
import { FILTER_OPTIONS, MOMO_ASSETS, STYLE_OPTIONS } from "./studioData";

interface MomoStylePanelProps {
	selectedStyleId: string;
	onSelectStyle: (styleId: string) => void;
	selectedFilterId: string;
	onSelectFilter: (filterId: string) => void;
	previewThumbnail?: string;
}

export const MomoStylePanel: React.FC<MomoStylePanelProps> = React.memo(
	({ selectedStyleId, onSelectStyle, selectedFilterId, onSelectFilter, previewThumbnail }) => {
		const [searchQuery, setSearchQuery] = useState("");
		const q = searchQuery.trim().toLowerCase();

		const filteredStyles = useMemo(
			() => (!q ? STYLE_OPTIONS : STYLE_OPTIONS.filter((s) => s.label.toLowerCase().includes(q))),
			[q],
		);

		const filteredFilters = useMemo(
			() => (!q ? FILTER_OPTIONS : FILTER_OPTIONS.filter((f) => f.label.toLowerCase().includes(q))),
			[q],
		);

		return (
			<aside
				aria-label="画框风格与滤镜"
				className="w-[232px] shrink-0 h-full momo-surface rounded-[24px] p-3.5 flex flex-col justify-between gap-4 overflow-y-auto select-none"
			>
				<div className="flex flex-col gap-4">
					{/* Search Pill */}
					<div className="relative">
						<Search
							className="w-3.5 h-3.5 text-[#7C8088] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
							strokeWidth={1.8}
						/>
						<input
							type="search"
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder="搜索风格与滤镜"
							aria-label="搜索风格与滤镜"
							className="w-full h-9 pl-9 pr-3.5 rounded-full bg-[#222428] border border-transparent focus:border-[#B9E2FA]/45 text-[12.5px] text-[#ECEFF2] placeholder:text-[#7D8188] focus:outline-none transition-colors"
						/>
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
										className={`momo-btn relative h-[38px] px-3 rounded-full flex items-center justify-between text-left text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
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
			</aside>
		);
	},
);

MomoStylePanel.displayName = "MomoStylePanel";

import {
	Circle,
	Folder,
	HelpCircle,
	Home,
	LayoutTemplate,
	type LucideIcon,
	Settings,
	Sparkles,
	User,
} from "lucide-react";
import React, { useState } from "react";
import logoMark from "@/assets/openscreen-mark.png";
import { getUserInitials, isValidAvatarSrc, useUserAuthStore } from "@/lib/commercial/userAuth";
import type { RailSection } from "./types";

interface MomoSidebarProps {
	activeSection: RailSection;
	onSelectSection: (section: RailSection) => void;
	onOpenLicense: () => void;
	onOpenAccount?: () => void;
}

const TOP_ITEMS: {
	id: RailSection;
	label: string;
	icon: LucideIcon;
}[] = [
	{ id: "home", label: "工程", icon: Home },
	{ id: "projects", label: "剪辑", icon: Folder },
	{ id: "media", label: "媒体库", icon: LayoutTemplate },
	{ id: "record", label: "录制", icon: Circle },
	{ id: "ai", label: "AI 导演", icon: Sparkles },
];

const BOTTOM_ITEMS: {
	id: RailSection;
	label: string;
	icon: LucideIcon;
}[] = [
	{ id: "settings", label: "模型", icon: Settings },
	{ id: "help", label: "快捷键", icon: HelpCircle },
];

export const MomoSidebar: React.FC<MomoSidebarProps> = React.memo(
	({ activeSection, onSelectSection, onOpenLicense, onOpenAccount }) => {
		const user = useUserAuthStore((s) => s.user);
		const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

		const hasAvatarImage = Boolean(
			user && isValidAvatarSrc(user.avatarUrl) && failedAvatarUrl !== user.avatarUrl,
		);
		const handleAccountClick = onOpenAccount ?? onOpenLicense;

		return (
			<aside
				aria-label="纸雀主导航"
				className="w-[68px] shrink-0 h-full bg-black flex flex-col items-center justify-between py-3.5 select-none z-20"
			>
				{/* Top Brand Mark + Primary Rail */}
				<div className="flex flex-col items-center w-full">
					<button
						type="button"
						onClick={onOpenAccount ?? onOpenLicense}
						title="纸雀个人中心 · 登录与会员"
						aria-label="打开纸雀个人中心"
						className="momo-btn w-[42px] h-[42px] rounded-[13px] bg-[#18191C] hover:bg-[#222429] border border-white/[0.06] hover:border-[#B9E2FA]/45 flex items-center justify-center mb-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA]"
					>
						<img src={logoMark} alt="" draggable={false} className="w-6 h-6 object-contain" />
					</button>

					<nav className="flex flex-col items-center gap-4 w-full" aria-label="主工作区切换">
						{TOP_ITEMS.map((item) => {
							const Icon = item.icon;
							const isActive = activeSection === item.id;
							return (
								<button
									key={item.id}
									type="button"
									onClick={() => onSelectSection(item.id)}
									className={`momo-btn group relative w-14 py-1.5 rounded-[14px] flex flex-col items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
										isActive
											? "text-[#F2F4F7] bg-[#16181B]"
											: "text-[#848890] hover:text-[#ECEFF2] hover:bg-[#121316]"
									}`}
								>
									<Icon
										className={`w-[18px] h-[18px] transition-colors ${
											isActive ? "text-[#B9E2FA]" : "text-[#848890] group-hover:text-[#ECEFF2]"
										}`}
										strokeWidth={1.65}
									/>
									<span className="text-[10px] font-medium leading-none tracking-[0.01em] whitespace-nowrap">
										{item.label}
									</span>
								</button>
							);
						})}
					</nav>
				</div>

				{/* Bottom Settings, Help & Avatar */}
				<div className="flex flex-col items-center gap-4 w-full">
					{BOTTOM_ITEMS.map((item) => {
						const Icon = item.icon;
						const isActive = activeSection === item.id;
						return (
							<button
								key={item.id}
								type="button"
								onClick={() => onSelectSection(item.id)}
								className={`momo-btn group w-14 py-1.5 rounded-[14px] flex flex-col items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
									isActive
										? "text-[#F2F4F7] bg-[#16181B]"
										: "text-[#848890] hover:text-[#ECEFF2] hover:bg-[#121316]"
								}`}
							>
								<Icon
									className={`w-[18px] h-[18px] transition-colors ${
										isActive ? "text-[#B9E2FA]" : "text-[#848890] group-hover:text-[#ECEFF2]"
									}`}
									strokeWidth={1.65}
								/>
								<span className="text-[10px] font-medium leading-none whitespace-nowrap">
									{item.label}
								</span>
							</button>
						);
					})}

					<button
						type="button"
						data-testid="sidebar-account-btn"
						onClick={handleAccountClick}
						title={
							user ? `${user.displayName || user.email} · 点击管理账号` : "登录 / 注册纸雀账号"
						}
						aria-label={user ? `${user.displayName || user.email} 账号中心` : "登录或注册纸雀账号"}
						className={`momo-btn relative mt-1 w-9 h-9 rounded-[11px] overflow-hidden flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9E2FA] ${
							user
								? "border border-[#B9E2FA]/45 bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white"
								: "border border-dashed border-white/25 bg-[#18191C] text-[#9A9EA6] hover:text-[#ECEFF2] hover:border-[#B9E2FA]/60 hover:bg-[#222429]"
						}`}
					>
						{user ? (
							hasAvatarImage ? (
								<img
									src={user.avatarUrl}
									alt={`${user.displayName || user.email} 的头像`}
									className="w-full h-full object-cover"
									onError={() => setFailedAvatarUrl(user.avatarUrl)}
								/>
							) : (
								<span className="text-[13px] font-bold leading-none select-none">
									{getUserInitials(user)}
								</span>
							)
						) : (
							<User className="w-[17px] h-[17px]" strokeWidth={1.8} />
						)}
						{user ? (
							<span
								aria-hidden="true"
								className="absolute right-0.5 bottom-0.5 w-2 h-2 rounded-full bg-[#B9E2FA] ring-1 ring-black"
							/>
						) : null}
					</button>
				</div>
			</aside>
		);
	},
);

MomoSidebar.displayName = "MomoSidebar";

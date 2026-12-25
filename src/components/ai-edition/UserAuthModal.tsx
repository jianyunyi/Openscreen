import { Camera, Crown, Loader2, LogOut, User } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useCommercialStore } from "@/lib/commercial/license";
import { getUserInitials, isValidAvatarSrc, useUserAuthStore } from "@/lib/commercial/userAuth";
import { ModalShell } from "./Modals";
import styles from "./NewEditorShell.module.css";

async function resizeImageToAvatarDataUrl(file: File): Promise<string> {
	if (!file.type.startsWith("image/")) {
		throw new Error("请选择图片文件（PNG / JPG / WebP / GIF）");
	}
	const objectUrl = URL.createObjectURL(file);
	try {
		const img = await new Promise<HTMLImageElement>((resolve, reject) => {
			const el = new Image();
			el.onload = () => resolve(el);
			el.onerror = () => reject(new Error("无法读取该图片"));
			el.src = objectUrl;
		});
		const size = 128;
		const canvas = document.createElement("canvas");
		canvas.width = size;
		canvas.height = size;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("浏览器不支持画布处理");
		const ratio = Math.max(size / Math.max(1, img.width), size / Math.max(1, img.height));
		const dw = img.width * ratio;
		const dh = img.height * ratio;
		ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
		return canvas.toDataURL("image/jpeg", 0.85);
	} finally {
		URL.revokeObjectURL(objectUrl);
	}
}

export function UserAuthModal() {
	const open = useUserAuthStore((s) => s.authModalOpen);
	const setOpen = useUserAuthStore((s) => s.setAuthModalOpen);
	const user = useUserAuthStore((s) => s.user);
	const login = useUserAuthStore((s) => s.login);
	const register = useUserAuthStore((s) => s.register);
	const updateProfile = useUserAuthStore((s) => s.updateProfile);
	const logout = useUserAuthStore((s) => s.logout);
	const setActivateModalOpen = useCommercialStore((s) => s.setActivateModalOpen);

	const [tab, setTab] = useState<"login" | "register">("login");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [displayName, setDisplayName] = useState("");
	const [avatarUrl, setAvatarUrl] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const avatarInputRef = useRef<HTMLInputElement | null>(null);

	const handleClose = () => {
		if (busy) return;
		setError(null);
		setOpen(false);
	};

	const handleAvatarPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		setError(null);
		try {
			const dataUrl = await resizeImageToAvatarDataUrl(file);
			setAvatarUrl(dataUrl);
			if (user) {
				setBusy(true);
				const res = await updateProfile({ avatarUrl: dataUrl });
				setBusy(false);
				if (res.ok) {
					toast.success("头像已更新");
				} else {
					setError(res.error ?? "更新头像失败");
				}
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : "读取头像失败");
		}
	};

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (busy) return;
		setError(null);
		const trimmedEmail = email.trim();
		if (!trimmedEmail || !password) {
			setError("请输入邮箱和密码");
			return;
		}
		setBusy(true);
		const res =
			tab === "login"
				? await login({ email: trimmedEmail, password })
				: await register({
						email: trimmedEmail,
						password,
						displayName: displayName.trim() || undefined,
						avatarUrl: avatarUrl.trim() || undefined,
					});
		setBusy(false);
		if (!res.ok) {
			setError(res.error ?? (tab === "login" ? "登录失败" : "注册失败"));
			return;
		}
		setPassword("");
		toast.success(tab === "login" ? "登录成功，欢迎回来！" : "注册成功，已自动登录！");
		setOpen(false);
	};

	const handleSaveProfileName = async () => {
		if (!user || busy) return;
		const nextName = displayName.trim();
		if (!nextName) return;
		setBusy(true);
		setError(null);
		const res = await updateProfile({ displayName: nextName });
		setBusy(false);
		if (res.ok) {
			toast.success("昵称已更新");
			setDisplayName("");
		} else {
			setError(res.error ?? "更新昵称失败");
		}
	};

	const previewAvatar = user ? user.avatarUrl : avatarUrl;

	return (
		<ModalShell
			open={open}
			onClose={handleClose}
			title={user ? "纸雀账号中心" : tab === "login" ? "登录纸雀账号" : "注册纸雀账号"}
		>
			<div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "4px 0" }}>
				<input
					ref={avatarInputRef}
					type="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					style={{ display: "none" }}
					aria-hidden="true"
					onChange={(e) => void handleAvatarPicked(e)}
				/>

				{user ? (
					<>
						<div style={{ display: "flex", alignItems: "center", gap: 14 }}>
							<button
								type="button"
								onClick={() => avatarInputRef.current?.click()}
								title="点击更换头像"
								style={{
									position: "relative",
									width: 60,
									height: 60,
									borderRadius: 16,
									overflow: "hidden",
									border: "1px solid rgba(185,226,250,0.45)",
									background: "linear-gradient(135deg, #2563eb, #0ea5e9)",
									color: "#fff",
									fontSize: 22,
									fontWeight: 700,
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									cursor: "pointer",
									flexShrink: 0,
								}}
							>
								{isValidAvatarSrc(previewAvatar) ? (
									<img
										src={previewAvatar}
										alt={user.displayName}
										style={{ width: "100%", height: "100%", objectFit: "cover" }}
									/>
								) : (
									<span>{getUserInitials(user)}</span>
								)}
								<span
									style={{
										position: "absolute",
										right: 2,
										bottom: 2,
										width: 20,
										height: 20,
										borderRadius: 999,
										background: "rgba(0,0,0,0.72)",
										display: "flex",
										alignItems: "center",
										justifyContent: "center",
									}}
								>
									<Camera size={11} color="#fff" />
								</span>
							</button>
							<div style={{ minWidth: 0, flex: 1 }}>
								<div style={{ fontSize: 15, fontWeight: 600, color: "var(--fg-emphasis)" }}>
									{user.displayName}
								</div>
								<div
									style={{
										fontSize: 12,
										color: "var(--muted)",
										overflow: "hidden",
										textOverflow: "ellipsis",
										whiteSpace: "nowrap",
									}}
								>
									{user.email}
								</div>
							</div>
						</div>

						<div style={{ display: "flex", gap: 8 }}>
							<input
								type="text"
								value={displayName}
								onChange={(e) => setDisplayName(e.target.value)}
								placeholder="修改昵称..."
								style={{ flex: 1 }}
							/>
							<button
								type="button"
								disabled={busy || !displayName.trim()}
								onClick={() => void handleSaveProfileName()}
								className={`${styles.btn} ${styles.btnSecondary}`}
							>
								保存
							</button>
						</div>

						{error ? <div style={{ fontSize: 12, color: "#f87171" }}>{error}</div> : null}

						<div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
							<button
								type="button"
								onClick={() => {
									setOpen(false);
									setActivateModalOpen(true);
								}}
								className={`${styles.btn} ${styles.btnPrimary}`}
								style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
							>
								<Crown size={14} />
								<span>打开 Pro 会员与激活中心</span>
							</button>
							<button
								type="button"
								onClick={() => {
									void logout();
									toast.info("已退出登录");
									setOpen(false);
								}}
								className={`${styles.btn} ${styles.btnSecondary}`}
								style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
							>
								<LogOut size={14} />
								<span>退出登录</span>
							</button>
						</div>
					</>
				) : (
					<form
						onSubmit={(e) => void handleSubmit(e)}
						style={{ display: "flex", flexDirection: "column", gap: 12 }}
					>
						<div style={{ display: "flex", gap: 6 }}>
							<button
								type="button"
								onClick={() => {
									setTab("login");
									setError(null);
								}}
								className={`${styles.btn} ${tab === "login" ? styles.btnPrimary : styles.btnSecondary}`}
								style={{ flex: 1 }}
							>
								登录
							</button>
							<button
								type="button"
								onClick={() => {
									setTab("register");
									setError(null);
								}}
								className={`${styles.btn} ${tab === "register" ? styles.btnPrimary : styles.btnSecondary}`}
								style={{ flex: 1 }}
							>
								注册
							</button>
						</div>

						{tab === "register" ? (
							<div style={{ display: "flex", alignItems: "center", gap: 12 }}>
								<button
									type="button"
									onClick={() => avatarInputRef.current?.click()}
									title="上传头像（可选）"
									style={{
										width: 48,
										height: 48,
										borderRadius: 14,
										overflow: "hidden",
										border: "1px dashed var(--border-hi)",
										background: "var(--surface-warm)",
										color: "var(--muted)",
										display: "flex",
										alignItems: "center",
										justifyContent: "center",
										cursor: "pointer",
										flexShrink: 0,
									}}
								>
									{isValidAvatarSrc(avatarUrl) ? (
										<img
											src={avatarUrl}
											alt="头像预览"
											style={{ width: "100%", height: "100%", objectFit: "cover" }}
										/>
									) : (
										<User size={20} />
									)}
								</button>
								<input
									type="text"
									value={displayName}
									onChange={(e) => setDisplayName(e.target.value)}
									placeholder="昵称（可选）"
									style={{ flex: 1 }}
								/>
							</div>
						) : null}

						<input
							type="email"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							placeholder="邮箱地址"
							autoComplete="email"
							required
						/>
						<input
							type="password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							placeholder={tab === "register" ? "设置密码（至少 6 位）" : "输入密码"}
							autoComplete={tab === "register" ? "new-password" : "current-password"}
							required
						/>

						{tab === "register" ? (
							<input
								type="url"
								value={avatarUrl.startsWith("data:") ? "" : avatarUrl}
								onChange={(e) => setAvatarUrl(e.target.value)}
								placeholder="或粘贴头像图片链接 https://...（可选）"
							/>
						) : null}

						{error ? <div style={{ fontSize: 12, color: "#f87171" }}>{error}</div> : null}

						<button
							type="submit"
							disabled={busy}
							className={`${styles.btn} ${styles.btnPrimary}`}
							style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
						>
							{busy ? <Loader2 size={14} className="animate-spin" /> : null}
							<span>{tab === "login" ? "登录" : "注册并登录"}</span>
						</button>

						<button
							type="button"
							onClick={() => {
								setOpen(false);
								setActivateModalOpen(true);
							}}
							className={`${styles.btn} ${styles.btnSecondary}`}
							style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
						>
							<Crown size={14} />
							<span>我有 Pro 激活码，直接激活</span>
						</button>
					</form>
				)}
			</div>
		</ModalShell>
	);
}

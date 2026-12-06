import {
	CheckCircle2,
	ClipboardPaste,
	Crown,
	ExternalLink,
	Gift,
	KeyRound,
	Loader2,
	RefreshCw,
	Search,
	ShieldCheck,
	Sparkles,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { brandNameFor, pick, useIsZh } from "@/lib/commercial/brandCopy";
import {
	COMMERCIAL_API_BASE_URL,
	FREE_DAILY_AI_LIMIT,
	getLicenseRemainingDays,
	LICENSE_TRIAL_URL,
	unbindAllDevices,
	useCommercialStore,
} from "@/lib/commercial/license";
import { ModalShell } from "./Modals";
import styles from "./NewEditorShell.module.css";

export function CommercialLicenseModal() {
	const open = useCommercialStore((s) => s.activateModalOpen);
	const setOpen = useCommercialStore((s) => s.setActivateModalOpen);
	const isPro = useCommercialStore((s) => s.isPro);
	const plan = useCommercialStore((s) => s.plan);
	const licensePayload = useCommercialStore((s) => s.licensePayload);
	const dailyAiUsed = useCommercialStore((s) => s.dailyAiUsed);
	const activateLicense = useCommercialStore((s) => s.activateLicense);
	const deactivateLicense = useCommercialStore((s) => s.deactivateLicense);

	const isZh = useIsZh();
	const brand = brandNameFor(isZh);
	const L = <T,>(zh: T, en: T) => pick(isZh, zh, en);

	const [inputKey, setInputKey] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [subPanel, setSubPanel] = useState<"none" | "trial" | "lookup" | "unbind">("none");
	const [trialContact, setTrialContact] = useState("");
	const [lookupOrderId, setLookupOrderId] = useState("");
	const [lookupContact, setLookupContact] = useState("");
	const [unbindOrderOrKey, setUnbindOrderOrKey] = useState("");
	const [unbindContact, setUnbindContact] = useState("");

	const handleClose = () => {
		if (busy) return;
		setError(null);
		setSubPanel("none");
		setOpen(false);
	};

	const claimOrRecoverLicense = async ({
		endpoint,
		body,
		fallbackError,
		successMessage,
		onSuccess,
	}: {
		endpoint: string;
		body: Record<string, string>;
		fallbackError: string;
		successMessage: string;
		onSuccess: () => void;
	}) => {
		setBusy(true);
		setError(null);
		try {
			const resp = await fetch(`${COMMERCIAL_API_BASE_URL}${endpoint}`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
			const data = (await resp.json()) as {
				ok?: boolean;
				licenseKey?: string;
				trialKey?: string;
				error?: string;
			};
			const key = data.licenseKey || data.trialKey;
			if (!resp.ok || !data.ok || !key) {
				setError(data.error ?? fallbackError);
				return;
			}
			const activated = await activateLicense(key);
			if (activated.valid) {
				onSuccess();
				setSubPanel("none");
				toast.success(successMessage);
				setOpen(false);
			} else {
				setInputKey(key);
				setError(activated.error ?? L("激活码校验失败", "License verification failed"));
			}
		} catch (err) {
			setError(
				err instanceof Error
					? err.message
					: L("网络请求失败，请检查网络连接", "Network request failed"),
			);
		} finally {
			setBusy(false);
		}
	};

	const handleClaimTrial = async () => {
		const contact = trialContact.trim();
		if (contact.length < 3 || busy) {
			setError(L("请输入有效的邮箱或微信/联系方式", "Enter a valid email or contact"));
			return;
		}
		await claimOrRecoverLicense({
			endpoint: "/api/waitlist",
			body: { contact, useCase: "desktop-in-app", willingPrice: "trial_7d" },
			fallbackError: L("领取体验码失败，请稍后重试", "Failed to issue trial key"),
			successMessage: L(
				`🎉 已为您直领并激活 7 天「${brand} Pro」体验！`,
				`🎉 7-day ${brand} Pro trial activated!`,
			),
			onSuccess: () => setTrialContact(""),
		});
	};

	const handleLookupOrder = async () => {
		const orderId = lookupOrderId.trim();
		const contact = lookupContact.trim();
		if (!orderId || !contact || busy) {
			setError(L("请同时填写支付订单号和下单邮箱/备注", "Enter both order ID and contact email"));
			return;
		}
		await claimOrRecoverLicense({
			endpoint: "/api/license/lookup",
			body: { orderId, contact },
			fallbackError: L("未找到匹配的已购订单", "No matching order found"),
			successMessage: L(`🎉 已找回订单并激活「${brand} Pro」`, `🎉 Order recovered and activated!`),
			onSuccess: () => {
				setLookupOrderId("");
				setLookupContact("");
			},
		});
	};

	const handleActivate = async () => {
		const trimmed = inputKey.trim();
		if (!trimmed || busy) return;
		setBusy(true);
		setError(null);
		try {
			const res = await activateLicense(trimmed);
			if (res.valid && res.payload) {
				setInputKey("");
				const tier =
					res.payload.p === "lifetime" ? L("终身旗舰版", "Lifetime") : L("Pro 会员", "Pro");
				toast.success(
					L(`🎉 恭喜！已成功激活「${brand} ${tier}」`, `🎉 ${brand} ${tier} activated. Enjoy!`),
				);
				setOpen(false);
			} else {
				if (res.status === "max_devices_reached") {
					setUnbindOrderOrKey((prev) => prev || trimmed);
					setSubPanel("unbind");
				}
				setError(res.error ?? L("激活码无效", "Invalid license key"));
			}
		} finally {
			setBusy(false);
		}
	};

	const handleUnbindAll = async () => {
		const target = unbindOrderOrKey.trim() || inputKey.trim();
		const contact = unbindContact.trim();
		if (!target || !contact || busy) {
			setError(
				L(
					"请填写「订单号或激活码」与下单邮箱/联系信息",
					"Enter your order ID (or license key) and contact email",
				),
			);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const isKey = target.replace(/\s+/g, "").startsWith("ZQ1-");
			const res = await unbindAllDevices(
				isKey ? { licenseKey: target, contact } : { orderId: target, contact },
			);
			if (!res.ok) {
				setError(res.error ?? L("解绑旧设备失败", "Failed to unbind devices"));
				return;
			}
			setSubPanel("none");
			setUnbindContact("");
			toast.success(
				res.message ??
					L(
						"已解绑全部旧设备，请重新点击「立即激活」",
						"All old devices unbound. Click Activate now.",
					),
			);
		} finally {
			setBusy(false);
		}
	};

	const remainingDays = getLicenseRemainingDays(licensePayload);
	const expiryLabel =
		licensePayload?.p === "lifetime"
			? L("永久有效（终身买断）", "Never expires (lifetime)")
			: licensePayload?.e
				? L(
						`有效期至 ${new Date(licensePayload.e).toLocaleDateString("zh-CN")}${remainingDays !== null ? `（剩余 ${remainingDays} 天）` : ""}`,
						`Valid until ${new Date(licensePayload.e).toLocaleDateString("en-US")}${remainingDays !== null ? ` (${remainingDays}d left)` : ""}`,
					)
				: L("有效", "Active");

	const handlePaste = async () => {
		try {
			const clip = await navigator.clipboard?.readText?.();
			if (clip) {
				setInputKey(clip.trim());
				if (error) setError(null);
			}
		} catch {
			toast.info(L("请使用 Ctrl+V 粘贴激活码", "Use Ctrl+V to paste your license key"));
		}
	};

	const openTrialPage = () => {
		if (typeof window.electronAPI?.openExternalUrl === "function") {
			void window.electronAPI.openExternalUrl(LICENSE_TRIAL_URL);
			return;
		}
		window.open(LICENSE_TRIAL_URL, "_blank", "noopener,noreferrer");
	};

	const openCheckoutPage = () => {
		const url = `${COMMERCIAL_API_BASE_URL}/checkout.html`;
		if (typeof window.electronAPI?.openExternalUrl === "function") {
			void window.electronAPI.openExternalUrl(url);
			return;
		}
		window.open(url, "_blank", "noopener,noreferrer");
	};

	const freeItems = [
		{ ok: true, text: L("原生 60fps 屏幕+摄像头录制", "Native 60fps screen + webcam recording") },
		{ ok: true, text: L("0 Token 一键成片模板无限用", "Unlimited 0-token one-click recipes") },
		{ ok: false, text: L("导出最高 720p + 右下角品牌水印", "Export up to 720p with a watermark") },
		{
			ok: false,
			text: L(
				`每日 ${FREE_DAILY_AI_LIMIT} 次 AI 对话自动剪辑`,
				`${FREE_DAILY_AI_LIMIT} AI editing turns per day`,
			),
		},
	];
	const proItems = [
		L("解锁 1080p / 4K 原画 60fps 导出", "1080p / 4K source-quality 60fps export"),
		L(`彻底去除右下角「${brand}」品牌水印`, `No "${brand}" watermark`),
		L("不限次数 AI 智能精修与字幕重排", "Unlimited AI edits and caption reflow"),
		L(
			"双设备绑定，核验后支持 7 天离线使用与自主解绑",
			"Up to 2 devices with 7-day offline grace & self-unbind",
		),
	];

	return (
		<ModalShell
			open={open}
			onClose={handleClose}
			title={L(`${brand} Pro 会员与授权激活`, `${brand} Pro & License Activation`)}
			subtitle={L(
				"解锁 1080p / 4K 原画无水印导出与无限次 AI 自动剪辑",
				"Unlock watermark-free 1080p / 4K export and unlimited AI editing",
			)}
		>
			<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
				{/* 当前状态卡片 */}
				<div
					style={{
						display: "flex",
						alignItems: "center",
						justifyContent: "space-between",
						padding: "12px 14px",
						borderRadius: 10,
						border: `1px solid ${isPro ? "var(--accent-border)" : "var(--border)"}`,
						background: isPro ? "var(--accent-soft)" : "var(--surface-warm)",
					}}
				>
					<div style={{ display: "flex", alignItems: "center", gap: 10 }}>
						<Crown
							size={20}
							style={{ color: isPro ? "var(--accent)" : "var(--brand-vermilion, var(--muted))" }}
						/>
						<div>
							<div style={{ fontWeight: 600, fontSize: 14, color: "var(--fg)" }}>
								{isPro
									? L(
											`${brand} ${plan === "lifetime" ? "终身旗舰版" : "Pro 专业版"}（已激活）`,
											`${brand} ${plan === "lifetime" ? "Lifetime" : "Pro"} (active)`,
										)
									: L(`${brand} 免费体验版`, `${brand} Free`)}
							</div>
							<div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
								{isPro
									? L(
											`授权账号标识：${licensePayload?.u ?? "VIP"} · ${expiryLabel}`,
											`Licensed to: ${licensePayload?.u ?? "VIP"} · ${expiryLabel}`,
										)
									: L(
											`今日免费 AI 精修额度：已用 ${dailyAiUsed} / ${FREE_DAILY_AI_LIMIT} 次 · 导出上限 720p（含水印）`,
											`Free AI turns today: ${dailyAiUsed} / ${FREE_DAILY_AI_LIMIT} used · Export capped at 720p (watermarked)`,
										)}
							</div>
						</div>
					</div>
					{isPro ? (
						<button
							type="button"
							className={`${styles.btn} ${styles.btnSecondary}`}
							onClick={() => {
								deactivateLicense();
								toast.info(
									L(
										"已解绑本机激活码，恢复为免费体验版",
										"License removed from this device. Back to Free.",
									),
								);
							}}
						>
							{L("解绑本机", "Deactivate")}
						</button>
					) : null}
				</div>

				{/* 权益对比 */}
				<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
					<div
						style={{
							padding: "12px",
							borderRadius: 10,
							border: "1px solid var(--border-soft)",
							background: "var(--surface)",
							fontSize: 12.5,
							lineHeight: 1.6,
						}}
					>
						<div style={{ fontWeight: 600, color: "var(--fg-2)", marginBottom: 6 }}>
							{L("免费体验版", "Free")}
						</div>
						{freeItems.map((item) => (
							<div key={item.text} style={{ color: "var(--muted)" }}>
								{item.ok ? "✓" : "•"} {item.text}
							</div>
						))}
					</div>
					<div
						style={{
							padding: "12px",
							borderRadius: 10,
							border: "1px solid var(--accent)",
							background: "var(--surface)",
							boxShadow: "inset 3px 0 0 var(--brand-vermilion, var(--accent))",
							fontSize: 12.5,
							lineHeight: 1.6,
						}}
					>
						<div
							style={{
								display: "flex",
								alignItems: "center",
								gap: 6,
								fontWeight: 600,
								color: "var(--fg)",
								marginBottom: 6,
							}}
						>
							<Sparkles size={14} style={{ color: "var(--accent)" }} />
							<span>{L(`${brand} Pro / 终身版`, `${brand} Pro / Lifetime`)}</span>
						</div>
						{proItems.map((text) => (
							<div key={text} style={{ color: "var(--fg)" }}>
								<CheckCircle2
									size={12}
									style={{ display: "inline", marginRight: 4, color: "var(--success)" }}
								/>
								{text}
							</div>
						))}
					</div>
				</div>

				{/* 激活码输入区 */}
				<div>
					<label
						htmlFor="zhique-license-input"
						style={{
							display: "flex",
							alignItems: "center",
							gap: 6,
							fontSize: 12.5,
							fontWeight: 600,
							color: "var(--fg-2)",
							marginBottom: 6,
						}}
					>
						<KeyRound size={14} />
						<span>
							{L("输入离线激活码（以 ZQ1- 开头）", "Enter offline license key (starts with ZQ1-)")}
						</span>
					</label>
					<div style={{ display: "flex", gap: 8 }}>
						<input
							id="zhique-license-input"
							type="text"
							value={inputKey}
							onChange={(e) => {
								setInputKey(e.target.value);
								if (error) setError(null);
							}}
							placeholder="ZQ1-eyJ2IjoxLCJwIjoibGlmZXRpbWUi..."
							className={styles.control}
							style={{ flex: 1, fontFamily: "var(--font-mono)", fontSize: 12 }}
							onKeyDown={(e) => {
								if (e.key === "Enter") {
									if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
									e.preventDefault();
									void handleActivate();
								}
							}}
						/>
						<button
							type="button"
							className={`${styles.btn} ${styles.btnSecondary}`}
							disabled={busy}
							title={L("从剪贴板粘贴激活码", "Paste from clipboard")}
							onClick={() => void handlePaste()}
						>
							<ClipboardPaste size={14} />
							<span>{L("粘贴", "Paste")}</span>
						</button>
						<button
							type="button"
							className={`${styles.btn} ${styles.btnPrimary}`}
							disabled={!inputKey.trim() || busy}
							onClick={() => void handleActivate()}
						>
							{busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
							<span>{L("立即激活", "Activate")}</span>
						</button>
					</div>
					{error ? (
						<div style={{ color: "var(--danger, #ef4444)", fontSize: 12, marginTop: 6 }}>
							{error}
						</div>
					) : null}
					<div
						style={{
							display: "flex",
							alignItems: "center",
							justifyContent: "space-between",
							flexWrap: "wrap",
							gap: 8,
							marginTop: 10,
							fontSize: 12,
							color: "var(--muted)",
						}}
					>
						<div style={{ display: "flex", alignItems: "center", gap: 12 }}>
							<button
								type="button"
								disabled={busy}
								onClick={() => {
									setError(null);
									setSubPanel((p) => (p === "trial" ? "none" : "trial"));
								}}
								style={{
									display: "inline-flex",
									alignItems: "center",
									gap: 4,
									background: "transparent",
									border: "none",
									padding: 0,
									color: subPanel === "trial" ? "var(--fg)" : "var(--accent)",
									fontWeight: 600,
									fontSize: 12,
									cursor: "pointer",
								}}
							>
								<Gift size={12} />
								<span>{L("应用内直领 7 天体验", "Instant 7-day trial")}</span>
							</button>
							<button
								type="button"
								disabled={busy}
								onClick={() => {
									setError(null);
									setSubPanel((p) => (p === "lookup" ? "none" : "lookup"));
								}}
								style={{
									display: "inline-flex",
									alignItems: "center",
									gap: 4,
									background: "transparent",
									border: "none",
									padding: 0,
									color: subPanel === "lookup" ? "var(--fg)" : "var(--fg-2)",
									fontWeight: 500,
									fontSize: 12,
									cursor: "pointer",
								}}
							>
								<Search size={12} />
								<span>{L("订单号找回激活码", "Recover order key")}</span>
							</button>
							<button
								type="button"
								disabled={busy}
								onClick={() => {
									setError(null);
									if (!unbindOrderOrKey && inputKey.trim()) {
										setUnbindOrderOrKey(inputKey.trim());
									}
									setSubPanel((p) => (p === "unbind" ? "none" : "unbind"));
								}}
								style={{
									display: "inline-flex",
									alignItems: "center",
									gap: 4,
									background: "transparent",
									border: "none",
									padding: 0,
									color: subPanel === "unbind" ? "var(--fg)" : "var(--fg-2)",
									fontWeight: 500,
									fontSize: 12,
									cursor: "pointer",
								}}
							>
								<RefreshCw size={12} />
								<span>{L("解绑全部旧设备", "Unbind all devices")}</span>
							</button>
						</div>
						<button
							type="button"
							onClick={openTrialPage}
							style={{
								display: "inline-flex",
								alignItems: "center",
								gap: 4,
								background: "transparent",
								border: "none",
								padding: 0,
								color: "var(--accent)",
								fontWeight: 600,
								fontSize: 12,
								cursor: "pointer",
							}}
						>
							<span>{L("领取 7 天体验码", "Get 7-day trial")}</span>
							<ExternalLink size={12} />
						</button>
						<button
							type="button"
							onClick={openCheckoutPage}
							style={{
								display: "inline-flex",
								alignItems: "center",
								gap: 4,
								background: "transparent",
								border: "none",
								padding: 0,
								color: "var(--accent)",
								fontWeight: 600,
								fontSize: 12,
								cursor: "pointer",
							}}
						>
							<span>{L("购买授权", "Buy a license")}</span>
							<ExternalLink size={12} />
						</button>
					</div>
					{subPanel === "trial" ? (
						<div
							style={{
								marginTop: 10,
								padding: "10px 12px",
								borderRadius: 10,
								border: "1px solid var(--border-soft)",
								background: "var(--surface)",
								display: "flex",
								gap: 8,
								alignItems: "center",
							}}
						>
							<input
								type="text"
								value={trialContact}
								onChange={(e) => setTrialContact(e.target.value)}
								placeholder={L(
									"输入邮箱或微信，无需跳转立即领取 7 天 Pro 体验码",
									"Enter email to claim & activate 7-day Pro trial",
								)}
								className={styles.control}
								style={{ flex: 1, fontSize: 12 }}
								disabled={busy}
							/>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								disabled={!trialContact.trim() || busy}
								onClick={() => void handleClaimTrial()}
							>
								{busy ? <Loader2 size={14} className="animate-spin" /> : <Gift size={14} />}
								<span>{L("领取并激活", "Claim & Activate")}</span>
							</button>
						</div>
					) : null}
					{subPanel === "lookup" ? (
						<div
							style={{
								marginTop: 10,
								padding: "10px 12px",
								borderRadius: 10,
								border: "1px solid var(--border-soft)",
								background: "var(--surface)",
								display: "flex",
								gap: 8,
								alignItems: "center",
								flexWrap: "wrap",
							}}
						>
							<input
								type="text"
								value={lookupOrderId}
								onChange={(e) => setLookupOrderId(e.target.value)}
								placeholder={L("支付订单号（如爱发电/面包多单号）", "Order ID")}
								className={styles.control}
								style={{ flex: "1 1 180px", fontSize: 12 }}
								disabled={busy}
							/>
							<input
								type="text"
								value={lookupContact}
								onChange={(e) => setLookupContact(e.target.value)}
								placeholder={L("下单邮箱 / 备注联系信息", "Buyer email / contact")}
								className={styles.control}
								style={{ flex: "1 1 160px", fontSize: 12 }}
								disabled={busy}
							/>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								disabled={!lookupOrderId.trim() || !lookupContact.trim() || busy}
								onClick={() => void handleLookupOrder()}
							>
								{busy ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
								<span>{L("找回并激活", "Recover & Activate")}</span>
							</button>
						</div>
					) : null}
					{subPanel === "unbind" ? (
						<div
							style={{
								marginTop: 10,
								padding: "10px 12px",
								borderRadius: 10,
								border: "1px solid var(--border-soft)",
								background: "var(--surface)",
								display: "flex",
								gap: 8,
								alignItems: "center",
								flexWrap: "wrap",
							}}
						>
							<input
								type="text"
								value={unbindOrderOrKey}
								onChange={(e) => setUnbindOrderOrKey(e.target.value)}
								placeholder={L("支付订单号或 ZQ1- 激活码", "Order ID or ZQ1- key")}
								className={styles.control}
								style={{ flex: "1 1 180px", fontSize: 12 }}
								disabled={busy}
							/>
							<input
								type="text"
								value={unbindContact}
								onChange={(e) => setUnbindContact(e.target.value)}
								placeholder={L("下单 / 领码邮箱或备注", "Buyer email / contact")}
								className={styles.control}
								style={{ flex: "1 1 160px", fontSize: 12 }}
								disabled={busy}
							/>
							<button
								type="button"
								className={`${styles.btn} ${styles.btnPrimary}`}
								disabled={
									(!unbindOrderOrKey.trim() && !inputKey.trim()) || !unbindContact.trim() || busy
								}
								onClick={() => void handleUnbindAll()}
							>
								{busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
								<span>{L("清空全部设备绑定", "Reset Devices")}</span>
							</button>
						</div>
					) : null}
				</div>
			</div>
		</ModalShell>
	);
}

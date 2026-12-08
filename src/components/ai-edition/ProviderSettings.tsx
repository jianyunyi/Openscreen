// Provider Settings popover/modal for the new editor's chat strip.
//
// UI: 3 screens stacked in the modal, navigated by URL-less state
// (mirroring axcut apps/web/src/App.tsx _p modal):
//  1. **list**         — grid of provider cards, each showing label, default
//                       model, and a CONNECTED / API KEY pill.
//  2. **connect-form** — single form per provider: model + optional baseUrl +
//                       optional reasoning effort + api-key field +
//                       Save/Disconnect buttons.
//
// Every provider is API-key based since 1.8.0 dropped the ChatGPT and Copilot
// OAuth providers (see provider-registry.ts); the device-challenge screen went
// with them. Credentials live in the safeStorage blob (LlmConfigStore) — the
// renderer never sees raw keys, only `kind`.
//
// `ProviderSettingsDialog` at the bottom is the only mount, and the only caller of the
// `open` / `onClose` component above it. Internal state is local-only.

import {
	AlertCircle,
	ArrowLeft,
	BookmarkPlus,
	Check,
	Loader2,
	Pencil,
	Plus,
	Trash2,
	Unplug,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useEditorDialogActions, useEditorDialogSection } from "@/contexts/EditorDialogsContext";
import { useScopedT } from "@/contexts/I18nContext";
import { runWithViewTransition } from "@/lib/viewTransition";
import { nativeBridgeClient } from "@/native/client";
import type {
	AiEditionLlmConfig,
	AiEditionLlmPreset,
	AiEditionLlmSnapshot,
} from "@/native/contracts";
import {
	getReasoningEffortLabel,
	getReasoningEffortOptions,
	PROVIDER_DEFINITIONS,
	type ProviderDefinition,
} from "../../../electron/ai-edition/provider-registry";
import { AiSkillsSettings } from "./AiSkillsSettings";
import { McpServerSettings } from "./McpServerSettings";
import { ModalShell } from "./Modals";
import styles from "./NewEditorShell.module.css";

type Mode = "list" | "form";

interface ProviderSettingsProps {
	open: boolean;
	onClose: () => void;
}

function ProviderSettings({ open, onClose }: ProviderSettingsProps) {
	const te = useScopedT("editor");
	const [snapshot, setSnapshot] = useState<AiEditionLlmSnapshot | null>(null);
	const [mode, setMode] = useState<Mode>("list");
	const [active, setActive] = useState<ProviderDefinition | null>(null);
	const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
	const [presetName, setPresetName] = useState("");
	const [config, setConfig] = useState<AiEditionLlmConfig | null>(null);
	const [apiKey, setApiKey] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const refreshSnapshot = useCallback(async (): Promise<AiEditionLlmSnapshot> => {
		try {
			const snap = await nativeBridgeClient.aiEdition.llmGetSnapshot();
			setSnapshot(snap);
			if (snap.config) setConfig(snap.config);
			return snap;
		} catch (err) {
			toast.error(te("providerSettings.loadFailed"), {
				description: err instanceof Error ? err.message : String(err),
			});
			throw err;
		}
	}, [te]);

	useEffect(() => {
		if (!open) return;
		void refreshSnapshot();
	}, [open, refreshSnapshot]);

	useEffect(() => {
		if (!open) {
			setMode("list");
			setActive(null);
			setEditingPresetId(null);
			setPresetName("");
			setApiKey("");
			setError(null);
		}
	}, [open]);

	const goBackToList = useCallback(() => {
		if (busy) return;
		runWithViewTransition(() => {
			setMode("list");
			setActive(null);
			setEditingPresetId(null);
			setPresetName("");
			setApiKey("");
			setError(null);
		});
	}, [busy]);

	// Escape is ours alone — see `closeOnEscape={false}` on the ModalShell below. While
	// ModalShell also handled it, both listeners fired for one keypress and its `onClose` won,
	// so Escape in the connect form left the dialog entirely (discarding a half-typed key)
	// instead of stepping back to the grid, and the branch below was dead.
	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !busy) {
				if (mode === "form") goBackToList();
				else onClose();
			}
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [open, busy, mode, onClose, goBackToList]);

	const openForm = (def: ProviderDefinition, preset?: AiEditionLlmPreset) => {
		runWithViewTransition(() => {
			setActive(def);
			setEditingPresetId(preset?.id ?? null);
			setPresetName(preset?.name ?? "");
			setApiKey("");
			setError(null);
			if (preset) {
				setConfig({
					provider: preset.provider,
					model: preset.model,
					baseUrl: preset.baseUrl ?? def.baseUrl,
					reasoningEffort: preset.reasoningEffort,
					allowAgentEdits: preset.allowAgentEdits,
					presetId: preset.id,
				});
			} else {
				setConfig((prev) => {
					const existing = prev?.provider === def.id && !prev.presetId ? prev : null;
					return {
						provider: def.id,
						model: existing?.model ?? def.defaultModel,
						baseUrl: existing?.baseUrl ?? def.baseUrl,
						reasoningEffort: existing?.reasoningEffort,
						allowAgentEdits: existing?.allowAgentEdits,
					};
				});
			}
			setMode("form");
		});
	};

	const openNewCustomPreset = () => {
		const compatDef =
			PROVIDER_DEFINITIONS.find((d) => d.id === "openai-compatible") ?? PROVIDER_DEFINITIONS[0];
		if (!compatDef) return;
		runWithViewTransition(() => {
			setActive(compatDef);
			setEditingPresetId(null);
			setPresetName("自定义预设");
			setApiKey("");
			setError(null);
			setConfig({
				provider: compatDef.id,
				model: compatDef.defaultModel,
				baseUrl: compatDef.baseUrl ?? "",
			});
			setMode("form");
		});
	};

	const close = () => {
		if (busy) return;
		onClose();
		setMode("list");
		setActive(null);
		setEditingPresetId(null);
		setPresetName("");
		setApiKey("");
		setError(null);
	};

	const suggestPresetName = (def: ProviderDefinition, cfg: AiEditionLlmConfig): string => {
		if (presetName.trim()) return presetName.trim();
		const host = (() => {
			try {
				return cfg.baseUrl ? new URL(cfg.baseUrl).hostname : "";
			} catch {
				return "";
			}
		})();
		const base = def.id === "openai-compatible" && host ? host : def.label;
		return cfg.model?.trim() ? `${base} · ${cfg.model.trim()}` : base;
	};

	const saveApiKey = async () => {
		if (!active || !config) return;
		setBusy(true);
		setError(null);
		try {
			if (editingPresetId || presetName.trim()) {
				const res = await nativeBridgeClient.aiEdition.llmSavePreset({
					...(editingPresetId ? { id: editingPresetId } : {}),
					name: suggestPresetName(active, config),
					provider: config.provider,
					model: config.model,
					baseUrl: config.baseUrl,
					reasoningEffort: config.reasoningEffort,
					allowAgentEdits: config.allowAgentEdits,
					...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
					inheritProviderKey: !editingPresetId && !apiKey.trim(),
					activate: true,
				});
				if (!res.success) {
					throw new Error(res.error ?? "Failed to save preset");
				}
				if (res.snapshot) setSnapshot(res.snapshot);
				else await refreshSnapshot();
				toast.success(`已保存并启用预设：${res.preset?.name ?? suggestPresetName(active, config)}`);
			} else {
				if (apiKey.trim()) {
					await nativeBridgeClient.aiEdition.llmSetApiKey(active.id, apiKey.trim());
				}
				const { presetId: _ignoredPreset, ...plainConfig } = config;
				await nativeBridgeClient.aiEdition.llmSetConfig(plainConfig);
				await refreshSnapshot();
				toast.success(te("providerSettings.saved", { provider: active.label }));
			}
			setApiKey("");
			setEditingPresetId(null);
			setPresetName("");
			setMode("list");
			setActive(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			setBusy(false);
		}
	};

	const saveAsNewPreset = async () => {
		if (!active || !config) return;
		setBusy(true);
		setError(null);
		try {
			const name = suggestPresetName(active, config);
			const res = await nativeBridgeClient.aiEdition.llmSavePreset({
				name,
				provider: config.provider,
				model: config.model,
				baseUrl: config.baseUrl,
				reasoningEffort: config.reasoningEffort,
				allowAgentEdits: config.allowAgentEdits,
				...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
				inheritProviderKey: !apiKey.trim(),
				activate: true,
			});
			if (!res.success) {
				throw new Error(res.error ?? "Failed to save preset");
			}
			if (res.snapshot) setSnapshot(res.snapshot);
			else await refreshSnapshot();
			toast.success(`已存为新预设并启用：${res.preset?.name ?? name}`);
			setApiKey("");
			setEditingPresetId(null);
			setPresetName("");
			setMode("list");
			setActive(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			setBusy(false);
		}
	};

	const activatePreset = async (preset: AiEditionLlmPreset) => {
		setBusy(true);
		try {
			const res = await nativeBridgeClient.aiEdition.llmActivatePreset(preset.id);
			if (!res.success) {
				toast.error(res.error ?? "切换预设失败");
				return;
			}
			if (res.snapshot) {
				setSnapshot(res.snapshot);
				if (res.snapshot.config) setConfig(res.snapshot.config);
			} else {
				await refreshSnapshot();
			}
			toast.success(`已切换至预设：${preset.name}`);
		} finally {
			setBusy(false);
		}
	};

	const deletePreset = async (preset: AiEditionLlmPreset) => {
		setBusy(true);
		try {
			const res = await nativeBridgeClient.aiEdition.llmDeletePreset(preset.id);
			if (!res.success) {
				toast.error(res.error ?? "删除预设失败");
				return;
			}
			if (res.snapshot) setSnapshot(res.snapshot);
			else await refreshSnapshot();
			toast.success(`已删除预设：${preset.name}`);
			if (editingPresetId === preset.id) {
				setEditingPresetId(null);
				setPresetName("");
				setMode("list");
				setActive(null);
			}
		} finally {
			setBusy(false);
		}
	};

	const disconnect = async () => {
		if (!active) return;
		setBusy(true);
		setError(null);
		try {
			const result = await nativeBridgeClient.aiEdition.llmDisconnect(active.id);
			// `snapshot` is not optional on the result, so a `?? refreshSnapshot()` fallback here
			// never ran — and `refreshSnapshot` is the only thing that calls `setSnapshot`. The
			// form and the grid behind it went on showing the provider as CONNECTED until the
			// dialog was closed and reopened.
			setSnapshot(result.snapshot);
			toast.success(te("providerSettings.disconnected", { provider: active.label }));
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			setBusy(false);
		}
	};

	return (
		<ModalShell
			open={open}
			onClose={close}
			closeOnEscape={false}
			title={te("providerSettings.title")}
			subtitle={te("providerSettings.subtitle")}
			wide
		>
			<div className={styles.providerBodyTransition}>
				{mode === "list" ? (
					<>
						<PresetList
							presets={snapshot?.presets ?? []}
							activePresetId={snapshot?.config?.presetId ?? null}
							busy={busy}
							onActivate={activatePreset}
							onEdit={(preset) => {
								const def = PROVIDER_DEFINITIONS.find((d) => d.id === preset.provider);
								if (def) openForm(def, preset);
							}}
							onDelete={deletePreset}
							onCreateCustom={openNewCustomPreset}
						/>
						<ProviderList
							connected={new Set(snapshot?.connectedProviders ?? [])}
							activeProvider={
								snapshot?.config?.presetId ? null : (snapshot?.config?.provider ?? null)
							}
							credentialSummary={snapshot?.credentialSummary ?? []}
							onPick={(def) => openForm(def)}
						/>
						<McpServerSettings open={open} />
						<AiSkillsSettings />
					</>
				) : active ? (
					<ProviderForm
						def={active}
						isConnected={(snapshot?.connectedProviders ?? []).includes(active.id)}
						credentialKind={
							snapshot?.credentialSummary.find((c) => c.providerId === active.id)?.credentialKind ??
							null
						}
						editingPreset={
							editingPresetId
								? (snapshot?.presets?.find((p) => p.id === editingPresetId) ?? null)
								: null
						}
						presetName={presetName}
						setPresetName={setPresetName}
						apiKey={apiKey}
						setApiKey={setApiKey}
						config={config}
						setConfig={setConfig}
						busy={busy}
						error={error}
						onBack={goBackToList}
						onSave={saveApiKey}
						onSaveAsNewPreset={saveAsNewPreset}
						onDeletePreset={
							editingPresetId
								? () => {
										const found = snapshot?.presets?.find((p) => p.id === editingPresetId);
										if (found) void deletePreset(found);
									}
								: undefined
						}
						onDisconnect={disconnect}
						listProviderModels={nativeBridgeClient.aiEdition.llmListProviderModels}
					/>
				) : null}
			</div>
		</ModalShell>
	);
}

/**
 * The one mount of {@link ProviderSettings} in the editor window, bound to the context that
 * carries which editor dialog is open.
 *
 * It sits beside `ShortcutsConfigDialog` in `App.tsx` rather than inside the chat panel, so the
 * app menu can offer it in every mode (issue #420). The dialog above stays a plain
 * `open` / `onClose` component: the settings unification this is the first step of will render
 * it as a section of a larger dialog, which is not a thing that can mount itself.
 */
export function ProviderSettingsDialog() {
	const section = useEditorDialogSection();
	const { closeDialog } = useEditorDialogActions();
	return <ProviderSettings open={section === "providers"} onClose={closeDialog} />;
}

function PresetList({
	presets,
	activePresetId,
	busy,
	onActivate,
	onEdit,
	onDelete,
	onCreateCustom,
}: {
	presets: AiEditionLlmPreset[];
	activePresetId: string | null;
	busy: boolean;
	onActivate: (preset: AiEditionLlmPreset) => void;
	onEdit: (preset: AiEditionLlmPreset) => void;
	onDelete: (preset: AiEditionLlmPreset) => void;
	onCreateCustom: () => void;
}) {
	return (
		<div className={styles.presetSection}>
			<div className={styles.presetHeader}>
				<span className={styles.presetHeaderTitle}>
					多配置预设（可保存多个 Key / 中转地址一键切换）
				</span>
				<button
					type="button"
					className={styles.presetAddBtn}
					onClick={onCreateCustom}
					disabled={busy}
				>
					<Plus size={12} />
					新建自定义预设
				</button>
			</div>
			{presets.length > 0 ? (
				<div className={styles.presetGrid}>
					{presets.map((preset) => {
						const isActive = preset.id === activePresetId;
						const host = (() => {
							try {
								return preset.baseUrl ? new URL(preset.baseUrl).hostname : "";
							} catch {
								return "";
							}
						})();
						const keyTag = preset.hasApiKey
							? "专属 Key"
							: preset.provider === "official-cn"
								? "免 Key 托管"
								: "共用引擎 Key";
						return (
							<div
								key={preset.id}
								className={`${styles.presetCard} ${isActive ? styles.active : ""}`}
							>
								<button
									type="button"
									className={styles.presetMainBtn}
									disabled={busy}
									onClick={() => void onActivate(preset)}
									title={`切换到预设：${preset.name}`}
								>
									<div className={styles.presetTitleRow}>
										<span className={styles.presetName}>{preset.name}</span>
										{isActive ? (
											<span className={`${styles.statusPill} ${styles.ready}`}>
												<Check size={10} />
												当前
											</span>
										) : null}
									</div>
									<span className={styles.presetMeta}>
										{preset.model || preset.provider}
										{host ? ` · ${host}` : ""} · {keyTag}
									</span>
								</button>
								<div className={styles.presetActions}>
									<button
										type="button"
										className={styles.presetIconBtn}
										disabled={busy}
										aria-label={`编辑预设 ${preset.name}`}
										title="编辑预设"
										onClick={() => onEdit(preset)}
									>
										<Pencil size={13} />
									</button>
									<button
										type="button"
										className={styles.presetIconBtn}
										disabled={busy}
										aria-label={`删除预设 ${preset.name}`}
										title="删除预设"
										onClick={() => void onDelete(preset)}
									>
										<Trash2 size={13} />
									</button>
								</div>
							</div>
						);
					})}
				</div>
			) : null}
		</div>
	);
}

function ProviderList({
	connected,
	activeProvider,
	credentialSummary,
	onPick,
}: {
	connected: Set<string>;
	activeProvider: string | null;
	credentialSummary: AiEditionLlmSnapshot["credentialSummary"];
	onPick: (def: ProviderDefinition) => void;
}) {
	const te = useScopedT("editor");
	return (
		<div className={styles.providerGrid}>
			{PROVIDER_DEFINITIONS.map((def) => {
				const isConnected = connected.has(def.id);
				const isActive = def.id === activeProvider;
				const summary = credentialSummary.find((c) => c.providerId === def.id);
				const isHostedMode =
					def.id === "official-cn" && isConnected && summary?.credentialKind !== "api-key";
				return (
					<button
						key={def.id}
						type="button"
						className={`${styles.providerCard} ${isActive ? styles.active : ""}`}
						onClick={() => onPick(def)}
					>
						<div className={styles.head}>
							<span className={styles.label}>{def.label}</span>
							{isConnected ? (
								<span className={`${styles.statusPill} ${styles.ready}`}>
									<Check size={12} />
									{isHostedMode
										? `${te("providerSettings.pillConnected")} · 免 Key`
										: te("providerSettings.pillConnected")}
								</span>
							) : (
								<span className={`${styles.statusPill} ${styles.idle}`}>
									<KeyIcon />
									{te("providerSettings.pillApiKey")}
								</span>
							)}
						</div>
						<span className={styles.model}>{def.defaultModel || "—"}</span>
					</button>
				);
			})}
		</div>
	);
}

function KeyIcon() {
	// tiny single-stroke "••• " icon as a span, avoids pulling in another lucide dep.
	return (
		<span
			aria-hidden
			style={{
				display: "inline-block",
				fontFamily: "var(--font-mono)",
				letterSpacing: "0.1em",
				fontSize: "11px",
			}}
		>
			•••
		</span>
	);
}

function ProviderForm({
	def,
	isConnected,
	credentialKind,
	editingPreset,
	presetName,
	setPresetName,
	apiKey,
	setApiKey,
	config,
	setConfig,
	busy,
	error,
	onBack,
	onSave,
	onSaveAsNewPreset,
	onDeletePreset,
	onDisconnect,
	listProviderModels,
}: {
	def: ProviderDefinition;
	isConnected: boolean;
	credentialKind: string | null;
	editingPreset: AiEditionLlmPreset | null;
	presetName: string;
	setPresetName: (v: string) => void;
	apiKey: string;
	setApiKey: (v: string) => void;
	config: AiEditionLlmConfig | null;
	setConfig: (c: AiEditionLlmConfig | null) => void;
	busy: boolean;
	error: string | null;
	onBack: () => void;
	onSave: () => void;
	onSaveAsNewPreset: () => void;
	onDeletePreset?: () => void;
	onDisconnect: () => void;
	listProviderModels: (
		providerId: string,
		presetId?: string,
	) => Promise<{ models: string[]; error?: string }>;
}) {
	const te = useScopedT("editor");
	const showBaseUrl = def.id === "openai-compatible" || Boolean(def.baseUrl);
	const canProbeModels = isConnected || Boolean(editingPreset?.hasApiKey);
	// Every provider exposes a live model list once connected: each hits its own
	// /models endpoint, or a probe call for MiniMax.
	const [modelOptions, setModelOptions] = useState<string[]>([]);
	const [modelsLoading, setModelsLoading] = useState(false);
	const [modelsError, setModelsError] = useState<string | null>(null);

	useEffect(() => {
		if (!canProbeModels) {
			setModelOptions([]);
			setModelsError(null);
			return;
		}
		let cancelled = false;
		setModelsLoading(true);
		setModelsError(null);
		void listProviderModels(def.id, editingPreset?.id)
			.then((result) => {
				if (cancelled) return;
				setModelOptions(result.models);
				setModelsError(result.error ?? null);
			})
			.catch((err) => {
				if (cancelled) return;
				setModelOptions([]);
				setModelsError(err instanceof Error ? err.message : String(err));
			})
			.finally(() => {
				if (!cancelled) setModelsLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [def.id, editingPreset?.id, canProbeModels, listProviderModels]);

	const modelSelectable = modelOptions.length > 0;

	return (
		<div className={styles.providerForm}>
			<div className={styles.title}>
				<button
					type="button"
					className={styles.backBtn}
					onClick={onBack}
					disabled={busy}
					title={te("providerSettings.back")}
					aria-label={te("providerSettings.back")}
				>
					<ArrowLeft size={16} />
					{te("providerSettings.back")}
				</button>
				<h3>{def.label}</h3>
				{isConnected ? (
					<span className={`${styles.statusPill} ${styles.ready}`}>
						<Check size={12} />
						{te("providerSettings.pillConnected")}{" "}
						{credentialKind && credentialKind !== "api-key"
							? `· ${credentialKind}`
							: def.id === "official-cn" && !credentialKind
								? "· 免 Key 托管"
								: ""}
					</span>
				) : (
					<span className={`${styles.statusPill} ${styles.idle}`}>
						{te("providerSettings.notConnected")}
					</span>
				)}
			</div>

			{def.setupHint ? (
				<p className={styles.hint} style={{ margin: "0 0 8px" }}>
					{def.setupHint}
				</p>
			) : null}

			<Field
				label={te("providerSettings.modelLabel")}
				hint={
					modelSelectable
						? te("providerSettings.modelHintLive")
						: modelsError
							? te("providerSettings.modelHintError", { error: modelsError })
							: isConnected
								? te("providerSettings.modelHintLoading")
								: undefined
				}
			>
				{modelSelectable ? (
					<select
						value={config?.model ?? def.defaultModel}
						onChange={(e) =>
							setConfig({
								...(config ?? { provider: def.id, model: def.defaultModel }),
								model: e.target.value,
							})
						}
						disabled={busy}
					>
						{!modelOptions.includes(config?.model ?? def.defaultModel) ? (
							<option value={config?.model ?? def.defaultModel}>
								{te("providerSettings.modelSavedOption", {
									model: config?.model ?? def.defaultModel,
								})}
							</option>
						) : null}
						{modelOptions.map((modelSlug) => (
							<option key={modelSlug} value={modelSlug}>
								{modelSlug}
							</option>
						))}
					</select>
				) : (
					<input
						type="text"
						value={config?.model ?? def.defaultModel}
						placeholder={def.defaultModel}
						onChange={(e) =>
							setConfig({
								...(config ?? { provider: def.id, model: def.defaultModel }),
								model: e.target.value,
							})
						}
						disabled={busy}
					/>
				)}
				{modelsLoading ? (
					<span
						className={styles.hint}
						style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
					>
						<Loader2 size={12} className="animate-spin" />
						{te("providerSettings.loadingModels")}
					</span>
				) : null}
			</Field>

			{showBaseUrl ? (
				<Field
					label={te("providerSettings.baseUrlLabel")}
					hint={te("providerSettings.baseUrlHint")}
				>
					<input
						type="text"
						value={config?.baseUrl ?? def.baseUrl ?? ""}
						placeholder={def.baseUrl ?? "https://…"}
						onChange={(e) =>
							setConfig({
								...(config ?? { provider: def.id, model: def.defaultModel }),
								baseUrl: e.target.value || undefined,
							})
						}
						disabled={busy}
					/>
				</Field>
			) : null}

			{def.supportsReasoningEffort ? (
				<Field label={te("providerSettings.reasoningEffortLabel")}>
					<select
						value={config?.reasoningEffort ?? "none"}
						onChange={(e) =>
							setConfig({
								...(config ?? { provider: def.id, model: def.defaultModel }),
								reasoningEffort: e.target.value,
							})
						}
						disabled={busy}
					>
						{getReasoningEffortOptions(def.id).map((r) => (
							<option key={r} value={r}>
								{getReasoningEffortLabel(def.id, r)}
							</option>
						))}
					</select>
				</Field>
			) : null}

			<Field
				label="预设名称（可选）"
				hint={
					editingPreset
						? "正在编辑此预设；点击「保存」会覆盖当前预设，也可点击「另存为新预设」。"
						: "填写名称或点击右下角「存为预设」，即可保存多组 Key / URL / 模型配置以便一键切换。"
				}
			>
				<input
					type="text"
					value={presetName}
					placeholder="例如：公司 DeepSeek / 本地 Ollama / 阿里百炼"
					onChange={(e) => setPresetName(e.target.value)}
					disabled={busy}
				/>
			</Field>

			<Field
				label={te("providerSettings.apiKeyLabel")}
				hint={
					editingPreset?.hasApiKey
						? "此预设已单独保存加密 API Key；留空沿用原 Key，填入新值将更新。"
						: def.id === "official-cn" && credentialKind !== "api-key"
							? "当前正使用纸雀免配 Key 托管服务；填入个人 Key 后将自动切换为自带 Key 模式（不消耗免费次数）。"
							: isConnected
								? te("providerSettings.apiKeyHintStored")
								: undefined
				}
			>
				<input
					type="password"
					value={apiKey}
					placeholder={
						editingPreset?.hasApiKey
							? "••••••（已保存此预设专属 Key）"
							: def.id === "official-cn"
								? credentialKind === "api-key"
									? "••••••（已保存个人 Key）"
									: "留空使用官方免配 Key 网关；也可填入个人 sk-…"
								: isConnected
									? "••••••"
									: "sk-…"
					}
					onChange={(e) => setApiKey(e.target.value)}
					disabled={busy}
				/>
			</Field>

			<Field
				label={te("providerSettings.projectEditsLabel")}
				hint={te("providerSettings.projectEditsHint")}
			>
				{/* The panes' switch, not a system checkbox. Inside the label, so the text toggles it too. */}
				<label
					style={{
						display: "flex",
						alignItems: "center",
						gap: 10,
						font: "500 13px var(--font-body)",
						color: "var(--fg-2)",
						cursor: "pointer",
					}}
				>
					<button
						type="button"
						className={`${styles.toggle} ${config?.allowAgentEdits !== false ? styles.isOn : ""}`}
						aria-pressed={config?.allowAgentEdits !== false}
						disabled={busy}
						onClick={() =>
							setConfig({
								...(config ?? { provider: def.id, model: def.defaultModel }),
								allowAgentEdits: config?.allowAgentEdits === false,
							})
						}
					/>
					{te("providerSettings.allowAgentEdits")}
				</label>
			</Field>

			{error ? (
				<p className={styles.errorRow}>
					<AlertCircle size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
					{error}
				</p>
			) : null}

			<div className={styles.actions}>
				<div className={styles.actionsLeft}>
					{editingPreset && onDeletePreset ? (
						<button
							type="button"
							className={`${styles.btn} ${styles.dangerBtn}`}
							onClick={onDeletePreset}
							disabled={busy}
						>
							<Trash2 size={14} />
							删除预设
						</button>
					) : isConnected ? (
						<button
							type="button"
							className={`${styles.btn} ${styles.dangerBtn}`}
							onClick={onDisconnect}
							disabled={busy}
						>
							<Unplug size={14} />
							{te("providerSettings.disconnect")}
						</button>
					) : null}
				</div>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnSecondary}`}
					onClick={onBack}
					disabled={busy}
				>
					{te("providerSettings.cancel")}
				</button>
				<button
					type="button"
					className={`${styles.btn} ${styles.btnSecondary}`}
					onClick={onSaveAsNewPreset}
					disabled={
						busy ||
						!config ||
						(!editingPreset?.hasApiKey &&
							!isConnected &&
							def.id !== "official-cn" &&
							!apiKey.trim())
					}
				>
					<BookmarkPlus size={14} />
					{editingPreset ? "另存为新预设" : "存为预设"}
				</button>
				{isConnected || editingPreset?.hasApiKey || def.id === "official-cn" ? (
					<button
						type="button"
						className={`${styles.btn} ${styles.btnPrimary}`}
						onClick={onSave}
						disabled={busy || !config}
					>
						{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
						{editingPreset ? "保存预设" : te("providerSettings.save")}
					</button>
				) : (
					<button
						type="button"
						className={`${styles.btn} ${styles.btnPrimary}`}
						onClick={onSave}
						disabled={busy || !apiKey.trim() || !config}
					>
						{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
						{apiKey.trim() ? te("providerSettings.saveAndUse") : te("providerSettings.save")}
					</button>
				)}
			</div>
		</div>
	);
}

function Field({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children: React.ReactNode;
}) {
	return (
		<div className={styles.field}>
			<label>{label}</label>
			{children}
			{/* A sentence, so it goes under the control across the row — not in the 96px label column. */}
			{hint ? <p className={styles.hint}>{hint}</p> : null}
		</div>
	);
}

import {
	AlertTriangle,
	Check,
	CheckCircle2,
	ClipboardCheck,
	Loader2,
	ShieldAlert,
	X,
} from "lucide-react";
import { useState } from "react";
import {
	auditEditPlanAgainstLive,
	type EditPlan,
	formatEditPlanAudit,
	formatEditPlanItem,
} from "@/lib/ai-edition/editPlan";
import { pick, useIsZh } from "@/lib/commercial/brandCopy";
import styles from "./NewEditorShell.module.css";

interface EditPlanCardProps {
	plan: EditPlan;
	liveRevision: number;
	applying: boolean;
	onApply: (options?: { ignoreConflict?: boolean }) => void;
	onDiscard: () => void;
}

export function EditPlanCard({
	plan,
	liveRevision,
	applying,
	onApply,
	onDiscard,
}: EditPlanCardProps) {
	const isZh = useIsZh();
	const [toolsExpanded, setToolsExpanded] = useState(false);

	const audits = auditEditPlanAgainstLive(plan, liveRevision);
	const hasStaleRevision = audits.some((a) => a.code === "revision-stale");
	const hasWarnings = audits.some((a) => a.severity === "warn" || a.severity === "error");

	return (
		<div
			data-testid="edit-plan-card"
			role="region"
			aria-label={pick(isZh, "AI 剪辑计划预览与审计", "AI Edit Plan Preview and Audit")}
			style={{
				margin: "6px 10px 8px",
				padding: "10px 12px",
				borderRadius: "var(--r-md)",
				border: hasStaleRevision
					? "1px solid color-mix(in srgb, #f59e0b 55%, var(--border))"
					: "1px solid color-mix(in srgb, var(--accent) 45%, var(--border))",
				background: "var(--surface)",
				boxShadow: "var(--elev-pop)",
				display: "flex",
				flexDirection: "column",
				gap: 8,
				maxHeight: 280,
				overflow: "auto",
			}}
		>
			<div
				style={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
					gap: 8,
				}}
			>
				<div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
					<ClipboardCheck
						size={14}
						style={{ color: hasStaleRevision ? "#f59e0b" : "var(--accent)", flexShrink: 0 }}
					/>
					<span
						style={{
							font: "600 12px/1.3 var(--font-body)",
							color: "var(--fg)",
							whiteSpace: "nowrap",
						}}
					>
						{pick(isZh, "剪辑计划预览 (Plan · Audit · Apply)", "Edit Plan (Plan · Audit · Apply)")}
					</span>
				</div>
				<span
					style={{
						font: "600 11px/1.2 var(--font-body)",
						padding: "2px 6px",
						borderRadius: 999,
						background: hasWarnings
							? "color-mix(in srgb, #f59e0b 16%, transparent)"
							: "color-mix(in srgb, var(--success) 16%, transparent)",
						color: hasWarnings ? "#f59e0b" : "var(--success)",
						flexShrink: 0,
					}}
				>
					{hasStaleRevision
						? pick(isZh, "版本有变更", "Revision Stale")
						: plan.hasChanges
							? pick(isZh, "待确认应用", "Ready to Apply")
							: pick(isZh, "无实质改动", "No Changes")}
				</span>
			</div>

			{plan.label ? (
				<div
					style={{
						font: "400 11px/1.4 var(--font-body)",
						color: "var(--muted)",
						overflow: "hidden",
						textOverflow: "ellipsis",
						whiteSpace: "nowrap",
					}}
				>
					{plan.source === "recipe"
						? pick(isZh, `模板方案：${plan.label}`, `Recipe: ${plan.label}`)
						: pick(isZh, `指令：${plan.label}`, `Prompt: ${plan.label}`)}
				</div>
			) : null}

			{plan.items.length > 0 ? (
				<div
					style={{
						display: "flex",
						flexDirection: "column",
						gap: 4,
						padding: "6px 8px",
						borderRadius: "var(--r-sm)",
						background: "var(--surface-warm)",
						border: "1px solid var(--border-soft)",
					}}
				>
					<div
						style={{
							font: "600 11px/1.2 var(--font-body)",
							color: "var(--muted)",
						}}
					>
						{pick(
							isZh,
							`拟变更项目（${plan.items.length}）`,
							`Planned Edits (${plan.items.length})`,
						)}
					</div>
					{plan.items.map((item, idx) => (
						<div
							key={`${item.kind}-${item.action}-${idx}`}
							style={{
								font: "500 12px/1.45 var(--font-body)",
								color: "var(--fg)",
								display: "flex",
								alignItems: "center",
								gap: 6,
							}}
						>
							<span
								aria-hidden="true"
								style={{
									width: 5,
									height: 5,
									borderRadius: 999,
									background: "var(--accent)",
									flexShrink: 0,
								}}
							/>
							<span>{formatEditPlanItem(item, isZh)}</span>
						</div>
					))}
				</div>
			) : null}

			<div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
				{audits.map((finding) => {
					const isWarn = finding.severity === "warn";
					const isError = finding.severity === "error";
					const color = isError ? "var(--danger)" : isWarn ? "#f59e0b" : "var(--success)";
					const Icon = isError ? ShieldAlert : isWarn ? AlertTriangle : CheckCircle2;
					return (
						<div
							key={finding.id}
							style={{
								display: "flex",
								alignItems: "center",
								gap: 6,
								font: "500 11px/1.4 var(--font-body)",
								color,
							}}
						>
							<Icon size={12} style={{ flexShrink: 0 }} />
							<span>{formatEditPlanAudit(finding, isZh)}</span>
						</div>
					);
				})}
			</div>

			{plan.toolCalls.length > 0 ? (
				<div>
					<button
						type="button"
						onClick={() => setToolsExpanded((v) => !v)}
						aria-expanded={toolsExpanded}
						style={{
							border: "none",
							background: "transparent",
							padding: 0,
							cursor: "pointer",
							font: "500 11px/1.3 var(--font-body)",
							color: "var(--muted)",
						}}
					>
						{toolsExpanded
							? pick(
									isZh,
									`收起工具执行明细 (${plan.toolCalls.length})`,
									`Hide tool trace (${plan.toolCalls.length})`,
								)
							: pick(
									isZh,
									`查看工具执行明细 (${plan.toolCalls.length})`,
									`Inspect tool trace (${plan.toolCalls.length})`,
								)}
					</button>
					{toolsExpanded ? (
						<div
							style={{
								marginTop: 4,
								display: "flex",
								flexDirection: "column",
								gap: 2,
								paddingLeft: 8,
								borderLeft: "2px solid var(--border-soft)",
							}}
						>
							{plan.toolCalls.map((call, idx) => (
								<div
									key={idx}
									style={{
										font: "400 11px/1.4 var(--font-body)",
										color: "var(--muted)",
									}}
								>
									{call.summary}
								</div>
							))}
						</div>
					) : null}
				</div>
			) : null}

			<div
				style={{
					display: "flex",
					alignItems: "center",
					justifyContent: "flex-end",
					gap: 6,
					paddingTop: 2,
				}}
			>
				<button
					type="button"
					disabled={applying}
					onClick={onDiscard}
					className={`${styles.btn} ${styles.btnSecondary}`}
					style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}
				>
					<X size={12} />
					<span>{pick(isZh, "放弃计划", "Discard")}</span>
				</button>
				{hasStaleRevision ? (
					<button
						type="button"
						disabled={applying}
						onClick={() => onApply({ ignoreConflict: true })}
						className={`${styles.btn} ${styles.btnPrimary}`}
						style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}
					>
						{applying ? (
							<Loader2 size={12} className="animate-spin" />
						) : (
							<AlertTriangle size={12} />
						)}
						<span>{pick(isZh, "覆盖冲突并应用", "Force Apply")}</span>
					</button>
				) : (
					<button
						type="button"
						disabled={applying || !plan.hasChanges}
						onClick={() => onApply({ ignoreConflict: false })}
						className={`${styles.btn} ${styles.btnPrimary}`}
						style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}
					>
						{applying ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
						<span>{pick(isZh, "确认应用剪辑", "Apply Plan")}</span>
					</button>
				)}
			</div>
		</div>
	);
}

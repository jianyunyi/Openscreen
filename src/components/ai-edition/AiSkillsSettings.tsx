// The Skills section of AI settings.
//
// Skills used to be a horizontal bar inside the chat panel, which cost the conversation
// its height. They now live here, and the composer calls one by typing `@` — see
// `activeMentionQuery` in lib/ai-edition/skills.ts. Built-in skills are read-only; a
// custom skill can be added or removed and is available to `@` immediately.

import { Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
	AI_SKILL_CATEGORY_LABELS,
	type AiSkillCategory,
	BUILTIN_AI_SKILLS,
	useAiSkillsStore,
} from "@/lib/ai-edition/skills";
import { useIsZh } from "@/lib/commercial/brandCopy";
import styles from "./NewEditorShell.module.css";

const CATEGORIES: AiSkillCategory[] = ["video", "audio", "effects", "workflow"];

export function AiSkillsSettings() {
	const isZh = useIsZh();
	const L = <T,>(zh: T, en: T): T => (isZh ? zh : en);
	const customSkills = useAiSkillsStore((s) => s.customSkills);
	const addCustomSkill = useAiSkillsStore((s) => s.addCustomSkill);
	const removeCustomSkill = useAiSkillsStore((s) => s.removeCustomSkill);

	const [name, setName] = useState("");
	const [category, setCategory] = useState<AiSkillCategory>("video");
	const [instruction, setInstruction] = useState("");

	const submit = () => {
		if (!name.trim() || !instruction.trim()) {
			toast.info(L("请填写技能名称和执行规范", "Give the skill a name and an instruction"));
			return;
		}
		addCustomSkill({ name, category, instruction });
		toast.success(L(`已添加技能「${name.trim()}」`, `Added skill "${name.trim()}"`));
		setName("");
		setInstruction("");
	};

	const fieldStyle: React.CSSProperties = {
		width: "100%",
		padding: "8px 10px",
		borderRadius: 8,
		border: "1px solid var(--border)",
		background: "var(--surface)",
		color: "var(--fg)",
		fontSize: 13,
	};
	const cardStyle: React.CSSProperties = {
		display: "flex",
		alignItems: "flex-start",
		gap: 10,
		padding: "10px 12px",
		borderRadius: 10,
		border: "1px solid var(--border)",
		background: "var(--surface)",
	};
	const tagStyle: React.CSSProperties = {
		flexShrink: 0,
		padding: "1px 8px",
		borderRadius: 999,
		fontSize: 10.5,
		fontWeight: 600,
		color: "var(--accent)",
		background: "color-mix(in oklab, var(--accent) 12%, transparent)",
	};

	return (
		<section
			data-testid="ai-skills-settings"
			style={{
				marginTop: 20,
				paddingTop: 16,
				borderTop: "1px solid var(--line, rgba(127,127,127,0.2))",
			}}
		>
			<div className={styles.providerForm} style={{ padding: 0 }}>
				<div className={styles.title}>
					<h3>
						<Sparkles size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
						{L("AI 技能", "AI skills")}
					</h3>
				</div>
				<p className={styles.hint} style={{ marginTop: 4 }}>
					{L(
						"在 AI 对话输入框中输入 @ 可以调用技能；技能不会占用对话窗口的高度。",
						"Type @ in the chat composer to call a skill; skills no longer take up chat height.",
					)}
				</p>

				<div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
					{BUILTIN_AI_SKILLS.map((skill) => (
						<div key={skill.id} style={cardStyle}>
							<span style={tagStyle}>{AI_SKILL_CATEGORY_LABELS[skill.category]}</span>
							<div style={{ minWidth: 0 }}>
								<strong style={{ fontSize: 13 }}>{skill.name}</strong>
								<p className={styles.hint} style={{ margin: "2px 0 0" }}>
									{skill.summary}
								</p>
							</div>
						</div>
					))}
				</div>

				{customSkills.length > 0 ? (
					<div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
						{customSkills.map((skill) => (
							<div key={skill.id} style={cardStyle}>
								<span style={tagStyle}>{AI_SKILL_CATEGORY_LABELS[skill.category]}</span>
								<div style={{ minWidth: 0, flex: 1 }}>
									<strong style={{ fontSize: 13 }}>{skill.name}</strong>
									<p className={styles.hint} style={{ margin: "2px 0 0" }}>
										{skill.summary}
									</p>
								</div>
								<button
									type="button"
									className={styles.btn}
									aria-label={L(`删除技能 ${skill.name}`, `Delete skill ${skill.name}`)}
									onClick={() => removeCustomSkill(skill.id)}
								>
									<Trash2 size={13} />
								</button>
							</div>
						))}
					</div>
				) : null}

				<div
					style={{
						marginTop: 16,
						paddingTop: 14,
						borderTop: "1px dashed var(--border-soft)",
						display: "flex",
						flexDirection: "column",
						gap: 8,
					}}
				>
					<strong style={{ fontSize: 12.5 }}>{L("自定义技能", "Custom skill")}</strong>
					<div style={{ display: "flex", gap: 8 }}>
						<input
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={L("技能名称，例如：品牌片头", "Skill name, e.g. Brand intro")}
							aria-label={L("技能名称", "Skill name")}
							style={fieldStyle}
						/>
						<select
							value={category}
							onChange={(e) => setCategory(e.target.value as AiSkillCategory)}
							aria-label={L("技能分类", "Skill category")}
							style={{ ...fieldStyle, width: 110, flexShrink: 0 }}
						>
							{CATEGORIES.map((value) => (
								<option key={value} value={value}>
									{AI_SKILL_CATEGORY_LABELS[value]}
								</option>
							))}
						</select>
					</div>
					<textarea
						value={instruction}
						onChange={(e) => setInstruction(e.target.value)}
						placeholder={L(
							"执行规范：告诉 AI 应该读取哪些信息、调用哪些工具、按什么标准剪辑",
							"Instruction: what to read, which tools to call, and the editing standard",
						)}
						aria-label={L("技能执行规范", "Skill instruction")}
						rows={3}
						style={{ ...fieldStyle, resize: "vertical", lineHeight: 1.5 }}
					/>
					<div>
						<button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={submit}>
							<Plus size={13} />
							{L("添加技能", "Add skill")}
						</button>
					</div>
				</div>
			</div>
		</section>
	);
}

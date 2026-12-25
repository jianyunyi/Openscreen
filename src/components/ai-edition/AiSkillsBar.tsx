import { Play, Plus, Sparkles, X } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import {
	AI_SKILL_CATEGORY_LABELS,
	type AiSkillCategory,
	BUILTIN_AI_SKILLS,
	useAiSkillsStore,
} from "@/lib/ai-edition/skills";

interface AiSkillsBarProps {
	disabled?: boolean;
	compact?: boolean;
	onRunSelected?: (promptText: string) => void;
}

export const AiSkillsBar: React.FC<AiSkillsBarProps> = ({
	disabled = false,
	compact = false,
	onRunSelected,
}) => {
	const customSkills = useAiSkillsStore((s) => s.customSkills);
	const activeSkillIds = useAiSkillsStore((s) => s.activeSkillIds);
	const toggleSkill = useAiSkillsStore((s) => s.toggleSkill);
	const addCustomSkill = useAiSkillsStore((s) => s.addCustomSkill);
	const removeCustomSkill = useAiSkillsStore((s) => s.removeCustomSkill);
	const allSkills = useMemo(() => [...BUILTIN_AI_SKILLS, ...customSkills], [customSkills]);

	const [adding, setAdding] = useState(false);
	const [name, setName] = useState("");
	const [category, setCategory] = useState<AiSkillCategory>("video");
	const [instruction, setInstruction] = useState("");

	const activeSkills = allSkills.filter((s) => activeSkillIds.includes(s.id));

	const handleCreate = (e: React.FormEvent) => {
		e.preventDefault();
		if (!name.trim() || !instruction.trim()) return;
		addCustomSkill({ name, category, instruction });
		setName("");
		setInstruction("");
		setAdding(false);
	};

	return (
		<div
			aria-label="AI 编辑 Skill 栏"
			className={
				compact
					? "rounded-[16px] bg-[#1C1D20] px-2.5 py-2 flex flex-col gap-1.5 border border-white/[0.04]"
					: "px-3 py-2 border-t border-white/[0.06] bg-[#14161A] flex flex-col gap-1.5"
			}
		>
			<div className="flex items-center justify-between gap-2">
				<div className="flex items-center gap-1.5 text-[11px] font-medium text-[#C8CCD4]">
					<Sparkles className="w-3 h-3 text-[#B9E2FA]" />
					<span>Skill 能力栏</span>
					{activeSkills.length > 0 && (
						<span className="px-1.5 py-0.2 rounded-full bg-[#B9E2FA]/15 text-[#B9E2FA] text-[10px]">
							已选 {activeSkills.length}
						</span>
					)}
				</div>
				<div className="flex items-center gap-1.5">
					{activeSkills.length > 0 && onRunSelected && (
						<button
							type="button"
							disabled={disabled}
							onClick={() =>
								onRunSelected(
									`请读取已启用的 Skill（${activeSkills.map((s) => s.name).join("、")}），直接对当前项目执行对应视频、音频与特效编辑。`,
								)
							}
							className="px-2 py-0.5 rounded-full bg-[#B9E2FA] text-[#090B0E] text-[10.5px] font-medium flex items-center gap-1 hover:opacity-90 disabled:opacity-40"
							title="立即让 AI 按所选 Skill 执行编辑"
						>
							<Play className="w-2.5 h-2.5 fill-current" />
							<span>执行</span>
						</button>
					)}
					<button
						type="button"
						disabled={disabled}
						onClick={() => setAdding((v) => !v)}
						title="新增自定义 Skill"
						aria-label="新增自定义 Skill"
						className="w-5 h-5 rounded-full bg-[#27292D] hover:bg-[#34373D] text-[#C8CCD4] hover:text-white flex items-center justify-center"
					>
						<Plus className="w-3 h-3" />
					</button>
				</div>
			</div>

			<div
				className={
					compact
						? "flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_88%,transparent)]"
						: "flex items-center gap-1.5 overflow-x-auto pb-0.5"
				}
			>
				{allSkills.map((skill) => {
					const active = activeSkillIds.includes(skill.id);
					return (
						<div key={skill.id} className="inline-flex items-center shrink-0">
							<button
								type="button"
								disabled={disabled}
								onClick={() => toggleSkill(skill.id)}
								title={`${AI_SKILL_CATEGORY_LABELS[skill.category]} · ${skill.summary}\n${skill.instruction}`}
								className={`px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors flex items-center gap-1 border ${
									active
										? "bg-[#B9E2FA]/18 border-[#B9E2FA]/70 text-[#EBF6FD]"
										: "bg-[#23252A] border-white/[0.06] text-[#9A9EA6] hover:text-[#ECEFF2] hover:border-white/20"
								}`}
							>
								{!compact && (
									<span className="text-[9.5px] opacity-75">
										{AI_SKILL_CATEGORY_LABELS[skill.category]}
									</span>
								)}
								<span>{skill.name}</span>
								{!skill.builtin && customSkills.some((c) => c.id === skill.id) && (
									<span
										role="button"
										tabIndex={-1}
										aria-label={`删除 ${skill.name}`}
										onClick={(e) => {
											e.stopPropagation();
											removeCustomSkill(skill.id);
										}}
										onKeyDown={(e) => {
											if (e.key === "Enter") {
												e.stopPropagation();
												removeCustomSkill(skill.id);
											}
										}}
										className="ml-0.5 opacity-60 hover:opacity-100"
									>
										<X className="w-2.5 h-2.5" />
									</span>
								)}
							</button>
						</div>
					);
				})}
			</div>

			{adding && (
				<form
					onSubmit={handleCreate}
					className="mt-1 p-2 rounded-[12px] bg-[#131418] border border-white/[0.08] flex flex-col gap-1.5"
				>
					<div className="flex gap-1.5">
						<input
							type="text"
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder="Skill 名称（如：B站高能混剪）"
							className="flex-1 min-w-0 rounded-[8px] bg-[#1F2126] px-2 py-1 text-[11px] text-[#ECEFF2] placeholder:text-[#7E828A] focus:outline-none"
							required
						/>
						<select
							value={category}
							onChange={(e) => setCategory(e.target.value as AiSkillCategory)}
							className="rounded-[8px] bg-[#1F2126] px-1.5 py-1 text-[11px] text-[#ECEFF2] focus:outline-none"
						>
							<option value="video">视频</option>
							<option value="audio">音频</option>
							<option value="effects">特效</option>
							<option value="workflow">成片</option>
						</select>
					</div>
					<textarea
						value={instruction}
						onChange={(e) => setInstruction(e.target.value)}
						placeholder="填写供 AI 读取的执行规范（如：先用 getTranscript 找重点，再用 addZooms + setAudio 调整）"
						rows={2}
						className="w-full rounded-[8px] bg-[#1F2126] px-2 py-1 text-[11px] text-[#ECEFF2] placeholder:text-[#7E828A] focus:outline-none resize-none"
						required
					/>
					<div className="flex justify-end gap-1.5">
						<button
							type="button"
							onClick={() => setAdding(false)}
							className="px-2 py-0.5 rounded-[7px] text-[11px] text-[#9A9EA6] hover:text-white"
						>
							取消
						</button>
						<button
							type="submit"
							className="px-2.5 py-0.5 rounded-[7px] bg-[#B9E2FA] text-[#090B0E] text-[11px] font-medium"
						>
							保存并启用
						</button>
					</div>
				</form>
			)}
		</div>
	);
};

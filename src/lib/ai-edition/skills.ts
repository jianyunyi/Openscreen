import { create } from "zustand";

export type AiSkillCategory = "video" | "audio" | "effects" | "workflow";

export interface AiEditingSkill {
	id: string;
	name: string;
	category: AiSkillCategory;
	summary: string;
	/** Detailed tool-calling playbook read by the AI agent before editing. */
	instruction: string;
	builtin?: boolean;
}

export const AI_SKILL_CATEGORY_LABELS: Record<AiSkillCategory, string> = {
	video: "视频",
	audio: "音频",
	effects: "特效",
	workflow: "成片",
};

export const BUILTIN_AI_SKILLS: AiEditingSkill[] = [
	{
		id: "skill-oral-clean",
		name: "口播去气口",
		category: "video",
		summary: "读取逐字稿停顿与口癖，批量裁剪无声空白",
		instruction:
			"先调用 getTranscriptWords（必要时结合 getTranscript）读取逐字词时间戳；识别超过 0.55 秒的无声气口、重复口误或无效口癖（如嗯/呃/那个），再调用 addTrims 或 removeWords 批量裁剪，保证画面与人声自然衔接。",
		builtin: true,
	},
	{
		id: "skill-cursor-zoom",
		name: "光标聚焦运镜",
		category: "video",
		summary: "读取鼠标轨迹并在点击密集区自动推拉放大",
		instruction:
			"先调用 getCurrentDocument 与 getCursorTrack 读取视频时长和鼠标轨迹，再调用 addAutoZooms（或针对重点操作区间调用 addZooms）在点击与焦点移动处添加平滑缩放关键帧，避免过于频繁的抖动缩放。",
		builtin: true,
	},
	{
		id: "skill-speed-pace",
		name: "冗余过程加速",
		category: "video",
		summary: "对无旁白等待过程施加 2x 变速快进",
		instruction:
			"先调用 getCurrentDocument 与 getTranscript 找出超过 2.5 秒无旁白或纯等待加载的时间段，调用 addSpeed 设置 1.8x–2.5x 倍速快进；关键讲解片段保持 1.0x 原速。",
		builtin: true,
	},
	{
		id: "skill-audio-polish",
		name: "人声与BGM混音",
		category: "audio",
		summary: "优化音轨增益、淡入淡出并压低背景音乐",
		instruction:
			"调用 getCurrentDocument 检查 audioTracks 音轨列表；使用 setAudio 为人声/旁白音轨设置合适增益（如 +2dB~+4dB）和柔和淡入淡出（fadeInMs=200, fadeOutMs=350）；若存在 music 类型背景音轨，将其 gainDb 压低至 -14dB~-18dB 防止盖过人声。",
		builtin: true,
	},
	{
		id: "skill-effects-cinema",
		name: "画框质感与特效",
		category: "effects",
		summary: "优化圆角阴影、背景虚化与重点视觉标注",
		instruction:
			"调用 getCurrentDocument 检查当前画布设置；使用 setEditorSettings 调整圆角、阴影与背景模糊（backgroundBlur），并可结合 addEffect 添加合适转场/视觉特效，在关键节点用 addAnnotation 添加简洁高亮提示框。",
		builtin: true,
	},
	{
		id: "skill-vertical-social",
		name: "9:16 竖屏成片",
		category: "workflow",
		summary: "适配竖屏画幅、居中构图、大字字幕与自动运镜",
		instruction:
			"依次执行：1) 调用 setAspectRatio 设为 '9:16'；2) 调用 setLayoutPreset 优化竖屏构图与摄像头画中画布局；3) 调用 setCaptionSettings 开启高对比度清晰字幕样式；4) 调用 addAutoZooms 增强竖屏小屏观看焦点。",
		builtin: true,
	},
];

const CUSTOM_SKILLS_STORAGE_KEY = "zhique.ai.customSkills.v1";
const ACTIVE_SKILLS_STORAGE_KEY = "zhique.ai.activeSkillIds.v1";

function loadCustomSkills(): AiEditingSkill[] {
	try {
		const raw = globalThis.localStorage?.getItem?.(CUSTOM_SKILLS_STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(s): s is AiEditingSkill =>
				Boolean(s) &&
				typeof s.id === "string" &&
				typeof s.name === "string" &&
				typeof s.instruction === "string",
		);
	} catch {
		return [];
	}
}

function saveCustomSkills(skills: AiEditingSkill[]): void {
	try {
		globalThis.localStorage?.setItem?.(CUSTOM_SKILLS_STORAGE_KEY, JSON.stringify(skills));
	} catch {
		// ignore storage errors
	}
}

function loadActiveSkillIds(): string[] {
	try {
		const raw = globalThis.localStorage?.getItem?.(ACTIVE_SKILLS_STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
	} catch {
		return [];
	}
}

function saveActiveSkillIds(ids: string[]): void {
	try {
		globalThis.localStorage?.setItem?.(ACTIVE_SKILLS_STORAGE_KEY, JSON.stringify(ids));
	} catch {
		// ignore storage errors
	}
}

interface AiSkillsState {
	customSkills: AiEditingSkill[];
	activeSkillIds: string[];
	toggleSkill: (id: string) => void;
	clearActiveSkills: () => void;
	addCustomSkill: (input: {
		name: string;
		category: AiSkillCategory;
		instruction: string;
		summary?: string;
	}) => AiEditingSkill;
	removeCustomSkill: (id: string) => void;
	getAllSkills: () => AiEditingSkill[];
	getActiveSkills: () => AiEditingSkill[];
	buildPromptWithSkills: (userPrompt: string) => string;
	buildPromptWithMentions: (userPrompt: string) => string;
}

/** The `@…` token being typed at the caret, if the caret sits inside one. */
export function activeMentionQuery(
	value: string,
	caret: number,
): { start: number; query: string } | null {
	const before = value.slice(0, Math.max(0, Math.min(caret, value.length)));
	const at = before.lastIndexOf("@");
	if (at < 0) return null;
	const previous = at === 0 ? "" : before[at - 1];
	// `a@b` is an address, not a mention: the @ must start the text or follow a space.
	if (previous && !/\s/.test(previous)) return null;
	const query = before.slice(at + 1);
	if (/\s/.test(query)) return null;
	return { start: at, query };
}

/** Skills whose name or summary matches the mention query, in menu order. */
export function filterSkillsForMention(
	query: string,
	all: readonly AiEditingSkill[],
	limit = 8,
): AiEditingSkill[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return all.slice(0, limit);
	return all
		.filter(
			(skill) =>
				skill.name.toLowerCase().includes(needle) || skill.summary.toLowerCase().includes(needle),
		)
		.slice(0, limit);
}

/** Resolve `@名字` mentions in a message to skills, and drop the @ from the prose. */
export function resolveSkillMentions(
	text: string,
	all: readonly AiEditingSkill[],
): { skills: AiEditingSkill[]; text: string } {
	const skills: AiEditingSkill[] = [];
	let clean = text;
	// Longest name first, so `@口播` cannot eat the start of `@口播去气口`.
	for (const skill of [...all].sort((a, b) => b.name.length - a.name.length)) {
		const token = `@${skill.name}`;
		if (!clean.includes(token)) continue;
		skills.push(skill);
		clean = clean.split(token).join(skill.name);
	}
	return { skills, text: clean.trim() };
}

export const useAiSkillsStore = create<AiSkillsState>((set, get) => ({
	customSkills: loadCustomSkills(),
	activeSkillIds: loadActiveSkillIds(),
	toggleSkill: (id) => {
		const current = get().activeSkillIds;
		const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
		saveActiveSkillIds(next);
		set({ activeSkillIds: next });
	},
	clearActiveSkills: () => {
		saveActiveSkillIds([]);
		set({ activeSkillIds: [] });
	},
	addCustomSkill: ({ name, category, instruction, summary }) => {
		const cleanName = name.trim().slice(0, 28);
		const cleanInst = instruction.trim().slice(0, 800);
		const skill: AiEditingSkill = {
			id: `custom-${Date.now()}`,
			name: cleanName,
			category,
			summary: (summary?.trim() || cleanInst).slice(0, 64),
			instruction: cleanInst,
			builtin: false,
		};
		const nextCustom = [...get().customSkills, skill];
		const nextActive = [...get().activeSkillIds, skill.id];
		saveCustomSkills(nextCustom);
		saveActiveSkillIds(nextActive);
		set({ customSkills: nextCustom, activeSkillIds: nextActive });
		return skill;
	},
	removeCustomSkill: (id) => {
		const nextCustom = get().customSkills.filter((s) => s.id !== id);
		const nextActive = get().activeSkillIds.filter((x) => x !== id);
		saveCustomSkills(nextCustom);
		saveActiveSkillIds(nextActive);
		set({ customSkills: nextCustom, activeSkillIds: nextActive });
	},
	getAllSkills: () => [...BUILTIN_AI_SKILLS, ...get().customSkills],
	getActiveSkills: () => {
		const all = get().getAllSkills();
		const activeSet = new Set(get().activeSkillIds);
		return all.filter((s) => activeSet.has(s.id));
	},
	buildPromptWithSkills: (userPrompt) => {
		const active = get().getActiveSkills();
		const cleanPrompt = userPrompt.trim();
		if (active.length === 0) return cleanPrompt;
		const skillSection = active
			.map(
				(s, idx) =>
					`${idx + 1}. 【${s.name}（${AI_SKILL_CATEGORY_LABELS[s.category]}）】\n执行规范：${s.instruction}`,
			)
			.join("\n");
		const taskLine =
			cleanPrompt || `请严格按照以上已启用的 ${active.length} 个 Skill 对当前项目执行剪辑编辑。`;
		return `[系统激活的编辑 Skill，请读取并调用对应的视频/音频/特效工具落实修改]\n${skillSection}\n\n[用户指令]\n${taskLine}`;
	},
	buildPromptWithMentions: (userPrompt) => {
		const { skills, text } = resolveSkillMentions(userPrompt, get().getAllSkills());
		if (skills.length === 0) return text;
		const skillSection = skills
			.map(
				(s, idx) =>
					`${idx + 1}. 【${s.name}（${AI_SKILL_CATEGORY_LABELS[s.category]}）】\n执行规范：${s.instruction}`,
			)
			.join("\n");
		return `[用户在本条消息中 @ 调用了以下编辑 Skill，请读取并调用对应工具落实修改]\n${skillSection}\n\n[用户指令]\n${text}`;
	},
}));

import { beforeEach, describe, expect, it } from "vitest";
import {
	type AiEditingSkill,
	activeMentionQuery,
	BUILTIN_AI_SKILLS,
	filterSkillsForMention,
	resolveSkillMentions,
	useAiSkillsStore,
} from "./skills";

describe("AI editing skills store", () => {
	beforeEach(() => {
		useAiSkillsStore.getState().clearActiveSkills();
		for (const c of useAiSkillsStore.getState().customSkills) {
			useAiSkillsStore.getState().removeCustomSkill(c.id);
		}
	});

	it("provides built-in skills across video, audio, effects, and workflow categories", () => {
		const categories = new Set(BUILTIN_AI_SKILLS.map((s) => s.category));
		expect(categories.has("video")).toBe(true);
		expect(categories.has("audio")).toBe(true);
		expect(categories.has("effects")).toBe(true);
		expect(categories.has("workflow")).toBe(true);
	});

	it("injects selected skill instructions into the AI prompt", () => {
		useAiSkillsStore.getState().toggleSkill("skill-audio-polish");
		useAiSkillsStore.getState().toggleSkill("skill-effects-cinema");

		const augmented = useAiSkillsStore.getState().buildPromptWithSkills("把声音调清晰并加点质感");
		expect(augmented).toContain("人声与BGM混音");
		expect(augmented).toContain("setAudio");
		expect(augmented).toContain("画框质感与特效");
		expect(augmented).toContain("addEffect");
		expect(augmented).toContain("把声音调清晰并加点质感");
	});

	it("supports creating and deleting custom skills", () => {
		const created = useAiSkillsStore.getState().addCustomSkill({
			name: "B站快剪",
			category: "video",
			instruction: "先调用 getTranscriptWords 删除停顿，再用 addAutoZooms 加缩放",
		});
		expect(
			useAiSkillsStore
				.getState()
				.getActiveSkills()
				.some((s) => s.id === created.id),
		).toBe(true);
		const prompt = useAiSkillsStore.getState().buildPromptWithSkills("");
		expect(prompt).toContain("B站快剪");
		expect(prompt).toContain("getTranscriptWords");

		useAiSkillsStore.getState().removeCustomSkill(created.id);
		expect(
			useAiSkillsStore
				.getState()
				.getAllSkills()
				.some((s) => s.id === created.id),
		).toBe(false);
	});
});

const CUSTOM_LONG: AiEditingSkill = {
	id: "custom-1",
	name: "口播",
	category: "video",
	summary: "短名技能",
	instruction: "裁剪所有口播片段",
	builtin: false,
};

describe("activeMentionQuery", () => {
	it("finds the mention at the caret after a space or at the start", () => {
		expect(activeMentionQuery("请 @口播", 5)).toEqual({ start: 2, query: "口播" });
		expect(activeMentionQuery("@口", 2)).toEqual({ start: 0, query: "口" });
	});

	it("rejects an email-like @ and a query that already has a space", () => {
		expect(activeMentionQuery("a@b", 3)).toBeNull();
		expect(activeMentionQuery("@口播 后面", 6)).toBeNull();
	});

	it("returns an empty query for a bare @", () => {
		expect(activeMentionQuery("文字 @", 4)).toEqual({ start: 3, query: "" });
	});
});

describe("filterSkillsForMention", () => {
	it("matches names and summaries, and lists everything for an empty query", () => {
		expect(filterSkillsForMention("", BUILTIN_AI_SKILLS).length).toBe(BUILTIN_AI_SKILLS.length);
		expect(filterSkillsForMention("运镜", BUILTIN_AI_SKILLS).map((s) => s.name)).toContain(
			"光标聚焦运镜",
		);
		expect(filterSkillsForMention("气口", BUILTIN_AI_SKILLS).map((s) => s.name)).toContain(
			"口播去气口",
		);
		expect(filterSkillsForMention("不存在的技能", BUILTIN_AI_SKILLS)).toEqual([]);
	});
});

describe("resolveSkillMentions", () => {
	it("turns @名字 into the skill and leaves the prose without the @", () => {
		const result = resolveSkillMentions("@口播去气口 帮我把停顿剪掉", BUILTIN_AI_SKILLS);
		expect(result.skills.map((s) => s.name)).toEqual(["口播去气口"]);
		expect(result.text).toBe("口播去气口 帮我把停顿剪掉");
	});

	it("prefers the longest name so a short custom skill cannot eat it", () => {
		const result = resolveSkillMentions("@口播去气口", [CUSTOM_LONG, ...BUILTIN_AI_SKILLS]);
		expect(result.skills.map((s) => s.name)).toEqual(["口播去气口"]);
		expect(result.text).toBe("口播去气口");
	});

	it("leaves a message without mentions untouched", () => {
		const result = resolveSkillMentions("普通一句话", BUILTIN_AI_SKILLS);
		expect(result.skills).toEqual([]);
		expect(result.text).toBe("普通一句话");
	});
});

describe("buildPromptWithMentions", () => {
	it("adds the mentioned skill's instruction and keeps the user's words", () => {
		const prompt = useAiSkillsStore
			.getState()
			.buildPromptWithMentions("用 @口播去气口 处理这条视频");
		expect(prompt).toContain("[用户指令]");
		expect(prompt).toContain("执行规范");
		expect(prompt).toContain("用 口播去气口 处理这条视频");
		expect(prompt).not.toContain("@口播去气口");
	});

	it("returns the plain message when nothing is mentioned", () => {
		expect(useAiSkillsStore.getState().buildPromptWithMentions(" 你好 ")).toBe("你好");
	});
});

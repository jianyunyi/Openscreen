import { beforeEach, describe, expect, it } from "vitest";
import { BUILTIN_AI_SKILLS, useAiSkillsStore } from "./skills";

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

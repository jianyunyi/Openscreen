// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAiSkillsStore } from "@/lib/ai-edition/skills";
import { AiSkillsSettings } from "./AiSkillsSettings";

vi.mock("@/contexts/I18nContext", () => ({
	useI18n: () => ({ locale: "zh-CN" }),
}));

beforeEach(() => {
	useAiSkillsStore.setState({ customSkills: [], activeSkillIds: [] });
});

afterEach(() => {
	cleanup();
});

describe("AI skills settings", () => {
	it("lists built-in skills and adds a custom one", () => {
		render(<AiSkillsSettings />);
		expect(screen.getByTestId("ai-skills-settings")).toBeInTheDocument();
		expect(screen.getByText("口播去气口")).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("技能名称"), {
			target: { value: "品牌片头" },
		});
		fireEvent.change(screen.getByLabelText("技能执行规范"), {
			target: { value: "先调用 addEffect 添加片头光效" },
		});
		fireEvent.click(screen.getByRole("button", { name: "添加技能" }));

		const [created] = useAiSkillsStore.getState().customSkills;
		expect(created?.name).toBe("品牌片头");
		expect(created?.instruction).toContain("addEffect");
		expect(screen.getByText("品牌片头")).toBeInTheDocument();
	});

	it("removes a custom skill", () => {
		useAiSkillsStore.getState().addCustomSkill({
			name: "临时技能",
			category: "video",
			instruction: "测试",
		});
		render(<AiSkillsSettings />);
		fireEvent.click(screen.getByRole("button", { name: "删除技能 临时技能" }));
		expect(useAiSkillsStore.getState().customSkills).toHaveLength(0);
	});
});

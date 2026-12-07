// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EditorDialogsProvider } from "@/contexts/EditorDialogsContext";
import { createEmptyDocument } from "@/lib/ai-edition/schema";
import { useProjectStore } from "@/lib/ai-edition/store/projectStore";
import { ChatStripPanel } from "./LeftPanel";

vi.mock("@/native/client", () => ({
	nativeBridgeClient: {
		aiEdition: {
			llmGetSnapshot: async () => ({
				config: { provider: "openai", model: "test" },
				connectedProviders: ["openai"],
			}),
			chatListSessions: async () => [],
			chatSelectSession: async () => null,
			chatCreateSession: async () => null,
			chatRun: vi.fn(),
			chatCancel: vi.fn(),
			save: async (document: unknown) => ({ success: true, document }),
			chatBudget: async () => null,
		},
	},
}));
vi.mock("@/contexts/I18nContext", () => ({
	useI18n: () => ({ locale: "zh-CN" }),
	useScopedT: () => (key: string) => key,
}));
vi.mock("sonner", () => ({
	toast: { error: vi.fn(), warning: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

beforeEach(() => {
	Element.prototype.scrollTo = vi.fn();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe = vi.fn();
			unobserve = vi.fn();
			disconnect = vi.fn();
		},
	);
	window.electronAPI = {
		onAiEditionChatEvent: () => vi.fn(),
	} as unknown as typeof window.electronAPI;
	useProjectStore.setState({
		projectId: "p",
		document: createEmptyDocument({ projectId: "p", title: "T" }),
		revision: 1,
	});
	localStorage.clear();
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	localStorage.clear();
});

function renderPanel() {
	return render(
		<TooltipProvider>
			<EditorDialogsProvider>
				<ChatStripPanel />
			</EditorDialogsProvider>
		</TooltipProvider>,
	);
}

describe("chat panel layout", () => {
	it("keeps the Skill bar out of the conversation panel", () => {
		renderPanel();
		// The skills live in the AI director panel; the chat column must not spend its
		// height on them, because that is what left the history a couple of lines tall.
		expect(screen.queryByText("Skill 能力栏")).toBeNull();
	});

	it("offers a separator that restores a dragged composer height", () => {
		localStorage.setItem("zhique.aiComposerHeight.v1", "320");
		renderPanel();
		const separator = screen.getByRole("separator", {
			name: /调节输入框与对话窗口高度/,
		});
		expect(separator).toHaveAttribute("aria-orientation", "horizontal");
		const dock = separator.nextElementSibling as HTMLElement | null;
		expect(dock?.style.height).toBe("320px");
	});

	it("leaves the composer at its natural height without a stored value", () => {
		renderPanel();
		const separator = screen.getByRole("separator", {
			name: /调节输入框与对话窗口高度/,
		});
		const dock = separator.nextElementSibling as HTMLElement | null;
		expect(dock?.style.height).toBe("");
	});
});

// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EditorDialogsProvider } from "@/contexts/EditorDialogsContext";
import { createEmptyDocument } from "@/lib/ai-edition/schema";
import { useProjectStore } from "@/lib/ai-edition/store/projectStore";
import { ChatStripPanel } from "./LeftPanel";

const api = vi.hoisted(() => ({
	run: vi.fn(),
	cancel: vi.fn(),
	save: vi.fn(),
	list: vi.fn(),
	select: vi.fn(),
	create: vi.fn(),
	error: vi.fn(),
	warning: vi.fn(),
	info: vi.fn(),
}));
vi.mock("@/native/client", () => ({
	nativeBridgeClient: {
		aiEdition: {
			llmGetSnapshot: async () => ({
				config: { provider: "openai", model: "test" },
				connectedProviders: ["openai"],
			}),
			chatListSessions: api.list,
			chatSelectSession: api.select,
			chatCreateSession: api.create,
			chatRun: api.run,
			chatCancel: api.cancel,
			save: api.save,
			chatBudget: async () => null,
		},
	},
}));
vi.mock("@/contexts/I18nContext", () => ({
	useI18n: () => ({ locale: "en" }),
	useScopedT: () => (key: string) => key,
}));
vi.mock("sonner", () => ({
	toast: { error: api.error, warning: api.warning, info: api.info },
}));

const session = {
	id: "s",
	projectId: "p",
	title: "s",
	messageCount: 0,
	createdAt: "2026-01-01T00:00:00Z",
	messages: [],
};

beforeEach(() => {
	vi.clearAllMocks();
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
	api.list.mockImplementation(async () => [session]);
	api.select.mockImplementation(async () => session);
	api.create.mockImplementation(async () => session);
	api.run.mockImplementation(() => new Promise<never>(() => undefined));
	api.cancel.mockResolvedValue({ accepted: true });
	api.save.mockImplementation(async (document: unknown) => ({ success: true, document }));
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function panel() {
	return render(
		<TooltipProvider>
			<EditorDialogsProvider>
				<ChatStripPanel />
			</EditorDialogsProvider>
		</TooltipProvider>,
	);
}

describe("composer send button", () => {
	it("sends the typed message when clicked", async () => {
		panel();
		await screen.findByText("s");
		const input = screen.getByRole("textbox");
		fireEvent.change(input, { target: { value: "Edit the video" } });
		fireEvent.click(screen.getByRole("button", { name: "chat.send" }));
		await waitFor(() => expect(api.run).toHaveBeenCalled());
		expect(api.run.mock.calls.at(-1)?.[2]).toContain("Edit the video");
	});

	it("says why a message cannot leave when no project is open", async () => {
		useProjectStore.setState({ projectId: null });
		panel();
		const input = await screen.findByRole("textbox");
		fireEvent.change(input, { target: { value: "Edit" } });
		fireEvent.click(screen.getByRole("button", { name: "chat.send" }));
		expect(api.info).toHaveBeenCalledWith("Open or record a project first");
		expect(api.run).not.toHaveBeenCalled();
	});

	it("focuses the composer when the button is clicked with nothing typed", async () => {
		panel();
		await screen.findByText("s");
		fireEvent.click(screen.getByRole("button", { name: "chat.send" }));
		expect(screen.getByRole("textbox")).toHaveFocus();
	});

	it("opens the skill menu on @ and sends the chosen skill's instruction", async () => {
		panel();
		await screen.findByText("s");
		const input = screen.getByRole("textbox") as HTMLTextAreaElement;
		fireEvent.change(input, { target: { value: "@口播" } });
		const option = await screen.findByRole("option", { name: /口播去气口/ });
		fireEvent.click(option);
		await waitFor(() => expect(input.value).toContain("@口播去气口 "));

		fireEvent.change(input, { target: { value: `${input.value}剪掉停顿` } });
		fireEvent.click(screen.getByRole("button", { name: "chat.send" }));
		await waitFor(() => expect(api.run).toHaveBeenCalled());
		const prompt = String(api.run.mock.calls.at(-1)?.[2]);
		expect(prompt).toContain("口播去气口");
		expect(prompt).toContain("执行规范");
	});
});

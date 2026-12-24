// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EditorDialogsProvider } from "@/contexts/EditorDialogsContext";
import { createEmptyDocument } from "@/lib/ai-edition/schema";
import { useProjectStore } from "@/lib/ai-edition/store/projectStore";
import { clearHistory, undo } from "@/lib/ai-edition/store/undo";
import { past } from "@/lib/ai-edition/store/undoStack";
import type { AiEditionChatResult } from "@/native/contracts";
import { ChatStripPanel } from "./LeftPanel";

const api = vi.hoisted(() => ({
	run: vi.fn(),
	cancel: vi.fn(),
	save: vi.fn(),
	list: vi.fn(),
	select: vi.fn(),
	create: vi.fn(),
	success: vi.fn(),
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
	toast: {
		success: api.success,
		error: api.error,
		warning: api.warning,
		info: api.info,
	},
}));

const session = {
	id: "s1",
	projectId: "p1",
	title: "Session 1",
	messageCount: 0,
	createdAt: "2026-12-08T12:00:00Z",
	messages: [],
};

function makeDoc(title: string, withZoom = false) {
	const doc = createEmptyDocument({ projectId: "p1", title });
	doc.timeline.clips.push({
		id: "clip-1",
		assetId: "asset-1",
		sourceStartSec: 0,
		sourceEndSec: 20,
		timelineStartSec: 0,
		timelineEndSec: 20,
		wordRefs: [],
		origin: "system",
		reason: "",
	});
	if (withZoom) {
		doc.zoomRanges.push({
			id: "zoom-1",
			clipId: "clip-1",
			sourceStartSec: 4,
			sourceEndSec: 8,
			startMs: 4000,
			endMs: 8000,
			depth: 2,
			focus: { cx: 0.5, cy: 0.5 },
			focusMode: "auto",
		});
	}
	return doc;
}

function renderPanel() {
	return render(
		<TooltipProvider>
			<EditorDialogsProvider>
				<ChatStripPanel />
			</EditorDialogsProvider>
		</TooltipProvider>,
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	clearHistory();
	globalThis.localStorage?.removeItem?.("zhique.aiReviewBeforeApply.v1");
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
		projectId: "p1",
		document: makeDoc("Initial"),
		revision: 1,
	});
	api.list.mockResolvedValue([session]);
	api.select.mockResolvedValue(session);
	api.create.mockResolvedValue(session);
	api.cancel.mockResolvedValue({ accepted: true });
	api.save.mockImplementation(async (document: unknown) => ({ success: true, document }));
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("ChatStripPanel Plan-Audit-Apply mode", () => {
	it("previews proposed edits before saving and commits cleanly on Apply", async () => {
		const proposed = makeDoc("Initial", true);
		const reply: AiEditionChatResult = {
			success: true,
			userMessageId: "u1",
			userMessageCheckpointId: undefined,
			assistantMessage: {
				id: "a1",
				role: "assistant",
				content: "Added zoom highlight",
				createdAt: "2026-12-08T12:00:00Z",
				toolCalls: [{ name: "addAutoZooms", summary: "Added 1 auto zoom" }],
			},
			document: proposed,
		};
		api.run.mockResolvedValue(reply);

		renderPanel();
		await screen.findByText("Session 1");

		const toggleBtn = screen.getByRole("button", { name: /先审阅剪辑计划|Review edit plan/ });
		fireEvent.click(toggleBtn);
		expect(toggleBtn).toHaveAttribute("aria-pressed", "true");

		fireEvent.change(screen.getByRole("textbox"), { target: { value: "Add zoom focus" } });
		fireEvent.click(screen.getByRole("button", { name: "chat.send" }));

		const card = await screen.findByTestId("edit-plan-card");
		expect(card).toBeVisible();
		expect(api.save).not.toHaveBeenCalled();
		expect(useProjectStore.getState().document?.zoomRanges).toHaveLength(0);

		const applyBtn = screen.getByRole("button", { name: /确认应用剪辑|Apply Plan/ });
		await act(async () => {
			fireEvent.click(applyBtn);
		});

		await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
		expect(screen.queryByTestId("edit-plan-card")).toBeNull();
		expect(useProjectStore.getState().document?.zoomRanges).toHaveLength(1);
		expect(past).toHaveLength(1);

		act(() => {
			undo();
		});
		expect(useProjectStore.getState().document?.zoomRanges).toHaveLength(0);
	});

	it("discards a pending plan without touching the live document", async () => {
		const proposed = makeDoc("Proposed", true);
		api.run.mockResolvedValue({
			success: true,
			assistantMessage: {
				id: "a2",
				role: "assistant",
				content: "Plan ready",
				createdAt: "2026-12-08T12:00:00Z",
			},
			document: proposed,
		} satisfies AiEditionChatResult);

		renderPanel();
		await screen.findByText("Session 1");

		fireEvent.click(screen.getByRole("button", { name: /先审阅剪辑计划|Review edit plan/ }));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "Zoom it" } });
		fireEvent.click(screen.getByRole("button", { name: "chat.send" }));

		await screen.findByTestId("edit-plan-card");
		fireEvent.click(screen.getByRole("button", { name: /放弃计划|Discard/ }));

		expect(screen.queryByTestId("edit-plan-card")).toBeNull();
		expect(api.save).not.toHaveBeenCalled();
		expect(useProjectStore.getState().document?.zoomRanges).toHaveLength(0);
	});

	it("surfaces stale revision audit and supports Force Apply", async () => {
		const proposed = makeDoc("Proposed", true);
		api.run.mockResolvedValue({
			success: true,
			assistantMessage: {
				id: "a3",
				role: "assistant",
				content: "Plan ready",
				createdAt: "2026-12-08T12:00:00Z",
			},
			document: proposed,
		} satisfies AiEditionChatResult);

		renderPanel();
		await screen.findByText("Session 1");

		fireEvent.click(screen.getByRole("button", { name: /先审阅剪辑计划|Review edit plan/ }));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "Zoom it" } });
		fireEvent.click(screen.getByRole("button", { name: "chat.send" }));

		await screen.findByTestId("edit-plan-card");

		act(() => {
			useProjectStore.getState().setDocument(makeDoc("Manual edit"), { history: true });
		});

		const forceBtn = await screen.findByRole("button", { name: /覆盖冲突并应用|Force Apply/ });
		await act(async () => {
			fireEvent.click(forceBtn);
		});

		await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
		expect(useProjectStore.getState().document?.zoomRanges).toHaveLength(1);
	});
});

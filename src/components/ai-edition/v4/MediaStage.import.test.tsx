// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createEmptyDocument } from "@/lib/ai-edition/schema";
import { useProjectStore } from "@/lib/ai-edition/store/projectStore";
import { MediaStage } from "./MediaStage";

const mocks = vi.hoisted(() => ({
	openVideoFilePicker: vi.fn(),
	getPathForFile: vi.fn(),
	createProject: vi.fn(),
	addAsset: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("@/contexts/I18nContext", () => ({
	useI18n: () => ({ locale: "zh-CN" }),
	useScopedT: () => (key: string) => key,
}));

vi.mock("sonner", () => ({
	toast: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
}));

function renderStage(onImportWebVideo?: (file: File) => Promise<void> | void) {
	return render(
		<TooltipProvider>
			<MediaStage
				onAddToTimeline={vi.fn(async () => undefined)}
				onImportWebVideo={onImportWebVideo}
			/>
		</TooltipProvider>,
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	useProjectStore.setState({
		projectId: null,
		document: null,
		createProject: mocks.createProject,
		addAsset: mocks.addAsset,
	} as Partial<ReturnType<typeof useProjectStore.getState>>);
	mocks.createProject.mockImplementation(async (title: string) => {
		const doc = createEmptyDocument({ projectId: "proj-auto", title });
		useProjectStore.setState({ projectId: doc.project.id, document: doc });
		return doc;
	});
	mocks.addAsset.mockResolvedValue({
		id: "asset-1",
		kind: "video",
		label: "demo.mp4",
		originalPath: "C:\\videos\\demo.mp4",
		cameraTrack: null,
	});
});

afterEach(() => {
	cleanup();
});

describe("MediaStage import button and mp4 support", () => {
	it("stays enabled without an open project, auto-creates a project, and imports mp4", async () => {
		mocks.openVideoFilePicker.mockResolvedValue({
			success: true,
			path: "C:\\videos\\demo.mp4",
			name: "demo.mp4",
		});
		Object.defineProperty(window, "electronAPI", {
			configurable: true,
			value: {
				openVideoFilePicker: mocks.openVideoFilePicker,
				getPathForFile: mocks.getPathForFile,
			},
		});

		renderStage();
		const btn = screen.getByTestId("media-import-btn");
		expect(btn).toBeEnabled();
		fireEvent.click(btn);

		await waitFor(() => expect(mocks.createProject).toHaveBeenCalledOnce());
		expect(mocks.openVideoFilePicker).toHaveBeenCalledOnce();
		expect(mocks.addAsset).toHaveBeenCalledWith("C:\\videos\\demo.mp4", "demo.mp4");
		expect(mocks.toastSuccess).toHaveBeenCalledWith("mediaStage.added");
	});

	it("surfaces picker error messages when openVideoFilePicker fails", async () => {
		mocks.openVideoFilePicker.mockResolvedValue({
			success: false,
			message: "Selected file is not a supported readable video file",
		});
		Object.defineProperty(window, "electronAPI", {
			configurable: true,
			value: {
				openVideoFilePicker: mocks.openVideoFilePicker,
			},
		});

		renderStage();
		fireEvent.click(screen.getByTestId("media-import-btn"));

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith("mediaStage.couldNotAddAsset", {
				description: "Selected file is not a supported readable video file",
			}),
		);
		expect(mocks.addAsset).not.toHaveBeenCalled();
	});

	it("does not show a success toast if addAsset returns null", async () => {
		mocks.openVideoFilePicker.mockResolvedValue({
			success: true,
			path: "C:\\videos\\demo.mp4",
			name: "demo.mp4",
		});
		mocks.addAsset.mockResolvedValue(null);
		Object.defineProperty(window, "electronAPI", {
			configurable: true,
			value: {
				openVideoFilePicker: mocks.openVideoFilePicker,
			},
		});

		renderStage();
		fireEvent.click(screen.getByTestId("media-import-btn"));

		await waitFor(() => expect(mocks.addAsset).toHaveBeenCalledOnce());
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	it("falls back to file input accepting .mp4 and delegates to onImportWebVideo when picker is absent", async () => {
		Object.defineProperty(window, "electronAPI", {
			configurable: true,
			value: undefined,
		});
		const onImportWebVideo = vi.fn(async () => undefined);
		renderStage(onImportWebVideo);

		const input = screen.getByTestId("media-import-input") as HTMLInputElement;
		expect(input.accept).toContain(".mp4");
		expect(input.accept).toContain("video/mp4");

		const clickSpy = vi.spyOn(input, "click");
		fireEvent.click(screen.getByTestId("media-import-btn"));
		expect(clickSpy).toHaveBeenCalledOnce();

		const file = new File([new Uint8Array([1, 2, 3])], "clip.mp4", { type: "video/mp4" });
		fireEvent.change(input, { target: { files: [file] } });

		await waitFor(() => expect(onImportWebVideo).toHaveBeenCalledWith(file));
		expect(mocks.addAsset).not.toHaveBeenCalled();
	});
});

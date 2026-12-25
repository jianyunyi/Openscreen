// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MomoTimeline } from "./MomoTimeline";
import type { MomoAudioClip, MomoOverlayClip, MomoVideoClip } from "./types";

const videoClip = (id: string, startSec: number): MomoVideoClip => ({
	id,
	title: `Video ${id}`,
	startSec,
	durationSec: 10,
	thumbnail: "",
	styleId: "default",
	script: "",
});

const audioClip: MomoAudioClip = {
	id: "a1",
	title: "BGM",
	startSec: 0,
	durationSec: 8,
	waveSeed: 1,
};

const overlayClip: MomoOverlayClip = {
	id: "o1",
	label: "标题文字",
	kind: "Text",
	effectKey: "text",
	startSec: 1,
	durationSec: 4,
};

function renderTimeline(overrides: Partial<React.ComponentProps<typeof MomoTimeline>> = {}) {
	const onDeleteSelected = vi.fn();
	const onSelectVideo = vi.fn();
	const onSelectAudio = vi.fn();
	const onSelectOverlay = vi.fn();
	render(
		<MomoTimeline
			videoClips={[videoClip("v1", 0), videoClip("v2", 10)]}
			audioClips={[audioClip]}
			overlayClips={[overlayClip]}
			selectedVideoId="v1"
			selectedAudioId=""
			selectedOverlayId=""
			activeTrackType="video"
			onSelectVideo={onSelectVideo}
			onSelectAudio={onSelectAudio}
			onSelectOverlay={onSelectOverlay}
			currentTime={2}
			maxSeconds={30}
			onSeek={vi.fn()}
			isPlaying={false}
			onTogglePlay={vi.fn()}
			onJumpSeconds={vi.fn()}
			onJumpClip={vi.fn()}
			canUndo={false}
			canRedo={false}
			canDelete={true}
			onUndo={vi.fn()}
			onRedo={vi.fn()}
			onSplitSelected={vi.fn()}
			onDeleteSelected={onDeleteSelected}
			onAddVideoClip={vi.fn()}
			onAddAudioClip={vi.fn()}
			bookmarkedTimes={[]}
			compactZoom={false}
			onToggleCompactZoom={vi.fn()}
			onNotify={vi.fn()}
			{...overrides}
		/>,
	);
	return { onDeleteSelected, onSelectVideo, onSelectAudio, onSelectOverlay };
}

afterEach(() => {
	cleanup();
});

describe("MomoTimeline right-click context menu delete action", () => {
	it("shows enabled delete action when right-clicking a video clip among multiple clips", () => {
		const { onDeleteSelected, onSelectVideo } = renderTimeline();
		fireEvent.contextMenu(screen.getByText("Video v2"));
		expect(onSelectVideo).toHaveBeenCalledWith("v2");
		const deleteBtn = screen.getByRole("menuitem", { name: "删除视频片段 (Del)" });
		expect(deleteBtn).toBeEnabled();
		fireEvent.click(deleteBtn);
		expect(onDeleteSelected).toHaveBeenCalledOnce();
	});

	it("keeps delete action visible (disabled) when only one video clip remains", () => {
		const { onDeleteSelected } = renderTimeline({
			videoClips: [videoClip("v1", 0)],
			canDelete: false,
		});
		fireEvent.contextMenu(screen.getByText("Video v1"));
		const deleteBtn = screen.getByRole("menuitem", { name: "删除视频片段 (Del)" });
		expect(deleteBtn).toBeVisible();
		expect(deleteBtn).toBeDisabled();
		expect(deleteBtn).toHaveAttribute("title", "至少保留 1 个视频片段");
		fireEvent.click(deleteBtn);
		expect(onDeleteSelected).not.toHaveBeenCalled();
	});

	it("always enables delete when right-clicking an audio clip even if canDelete is false", () => {
		const { onDeleteSelected, onSelectAudio } = renderTimeline({
			videoClips: [videoClip("v1", 0)],
			canDelete: false,
		});
		fireEvent.contextMenu(screen.getByTitle("BGM"));
		expect(onSelectAudio).toHaveBeenCalledWith("a1");
		const deleteBtn = screen.getByRole("menuitem", { name: "删除音频轨道 (Del)" });
		expect(deleteBtn).toBeEnabled();
		fireEvent.click(deleteBtn);
		expect(onDeleteSelected).toHaveBeenCalledOnce();
	});

	it("always enables delete when right-clicking an overlay clip even if canDelete is false", () => {
		const { onDeleteSelected, onSelectOverlay } = renderTimeline({
			videoClips: [videoClip("v1", 0)],
			canDelete: false,
		});
		fireEvent.contextMenu(screen.getByText("标题文字"));
		expect(onSelectOverlay).toHaveBeenCalledWith("o1");
		const deleteBtn = screen.getByRole("menuitem", { name: "删除标注与特效 (Del)" });
		expect(deleteBtn).toBeEnabled();
		fireEvent.click(deleteBtn);
		expect(onDeleteSelected).toHaveBeenCalledOnce();
	});
});

// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUserAuthStore } from "@/lib/commercial/userAuth";
import { MomoSidebar } from "./MomoSidebar";

beforeEach(() => {
	globalThis.localStorage?.clear?.();
	useUserAuthStore.setState({ user: null, token: null, authModalOpen: false });
});

afterEach(() => {
	cleanup();
});

describe("MomoSidebar bottom-left account button", () => {
	it("shows login/register button when signed out and triggers onOpenAccount", () => {
		const onOpenAccount = vi.fn();
		const onOpenLicense = vi.fn();
		render(
			<MomoSidebar
				activeSection="projects"
				onSelectSection={vi.fn()}
				onOpenLicense={onOpenLicense}
				onOpenAccount={onOpenAccount}
			/>,
		);
		const accountBtn = screen.getByTestId("sidebar-account-btn");
		expect(accountBtn).toHaveAttribute("aria-label", "登录或注册纸雀账号");
		expect(accountBtn.querySelector("img")).toBeNull();
		fireEvent.click(accountBtn);
		expect(onOpenAccount).toHaveBeenCalledOnce();
		expect(onOpenLicense).not.toHaveBeenCalled();
	});

	it("renders the user avatar image after login and falls back to initials on error", () => {
		useUserAuthStore.setState({
			token: "tok_123",
			user: {
				id: "usr_1",
				email: "alice@example.com",
				displayName: "Alice",
				avatarUrl: "https://example.com/alice.png",
				createdAt: "2026-12-25T08:00:00.000Z",
			},
		});
		render(
			<MomoSidebar activeSection="projects" onSelectSection={vi.fn()} onOpenLicense={vi.fn()} />,
		);
		const accountBtn = screen.getByTestId("sidebar-account-btn");
		expect(accountBtn).toHaveAttribute("aria-label", "Alice 账号中心");
		const img = screen.getByRole("img", { name: "Alice 的头像" });
		expect(img).toHaveAttribute("src", "https://example.com/alice.png");

		fireEvent.error(img);
		expect(screen.getByText("A")).toBeVisible();
	});
});

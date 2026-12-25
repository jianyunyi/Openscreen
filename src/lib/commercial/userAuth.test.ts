// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUserInitials, isValidAvatarSrc, useUserAuthStore } from "./userAuth";

const SAMPLE_USER = {
	id: "usr_123",
	email: "alice@example.com",
	displayName: "Alice",
	avatarUrl: "https://example.com/alice.png",
	createdAt: "2026-12-25T08:00:00.000Z",
};

beforeEach(() => {
	globalThis.localStorage?.clear?.();
	useUserAuthStore.setState({ user: null, token: null, authModalOpen: false });
});

describe("userAuth store", () => {
	it("registers, persists user + token, and returns initials", async () => {
		const fetchFn = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ ok: true, token: "tok_reg", user: SAMPLE_USER }), {
				status: 201,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const result = await useUserAuthStore.getState().register(
			{
				email: "alice@example.com",
				password: "password123",
				displayName: "Alice",
				avatarUrl: "https://example.com/alice.png",
			},
			{ baseUrl: "https://example.workers.dev", fetchFn },
		);
		expect(result.ok).toBe(true);
		expect(useUserAuthStore.getState().token).toBe("tok_reg");
		expect(useUserAuthStore.getState().user?.avatarUrl).toBe("https://example.com/alice.png");
		expect(getUserInitials(SAMPLE_USER)).toBe("A");
		expect(isValidAvatarSrc(SAMPLE_USER.avatarUrl)).toBe(true);
		expect(isValidAvatarSrc("javascript:alert(1)")).toBe(false);
	});

	it("logs in, updates avatar profile, and logs out cleanly", async () => {
		const loginFetch = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ ok: true, token: "tok_login", user: SAMPLE_USER }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const loginRes = await useUserAuthStore
			.getState()
			.login(
				{ email: "alice@example.com", password: "password123" },
				{ baseUrl: "https://example.workers.dev", fetchFn: loginFetch },
			);
		expect(loginRes.ok).toBe(true);

		const updatedUser = { ...SAMPLE_USER, avatarUrl: "https://example.com/new.png" };
		const profileFetch = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ ok: true, user: updatedUser }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const updRes = await useUserAuthStore
			.getState()
			.updateProfile(
				{ avatarUrl: "https://example.com/new.png" },
				{ baseUrl: "https://example.workers.dev", fetchFn: profileFetch },
			);
		expect(updRes.ok).toBe(true);
		expect(useUserAuthStore.getState().user?.avatarUrl).toBe("https://example.com/new.png");

		const logoutFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
		await useUserAuthStore
			.getState()
			.logout({ baseUrl: "https://example.workers.dev", fetchFn: logoutFetch });
		expect(useUserAuthStore.getState().user).toBeNull();
		expect(useUserAuthStore.getState().token).toBeNull();
	});

	it("clears session when refreshSession receives 401", async () => {
		useUserAuthStore.setState({ user: SAMPLE_USER, token: "expired_tok" });
		const fetchFn = vi
			.fn()
			.mockResolvedValue(new Response(JSON.stringify({ ok: false }), { status: 401 }));
		await useUserAuthStore
			.getState()
			.refreshSession({ baseUrl: "https://example.workers.dev", fetchFn });
		expect(useUserAuthStore.getState().user).toBeNull();
		expect(useUserAuthStore.getState().token).toBeNull();
	});
});

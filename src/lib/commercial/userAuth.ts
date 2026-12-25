import { create } from "zustand";
import { COMMERCIAL_API_BASE_URL } from "./license";

export interface AuthUser {
	id: string;
	email: string;
	displayName: string;
	avatarUrl: string;
	createdAt: string;
}

const AUTH_STORAGE_KEY = "zhique.userAuth.v1";

interface PersistedAuthState {
	user: AuthUser | null;
	token: string | null;
}

function loadPersistedAuth(): PersistedAuthState {
	try {
		const raw = globalThis.localStorage?.getItem?.(AUTH_STORAGE_KEY);
		if (!raw) return { user: null, token: null };
		const parsed = JSON.parse(raw) as Partial<PersistedAuthState>;
		if (
			parsed?.token &&
			typeof parsed.token === "string" &&
			parsed?.user &&
			typeof parsed.user.email === "string"
		) {
			return {
				token: parsed.token,
				user: {
					id: String(parsed.user.id ?? ""),
					email: parsed.user.email,
					displayName: String(parsed.user.displayName ?? parsed.user.email.split("@")[0] ?? ""),
					avatarUrl: typeof parsed.user.avatarUrl === "string" ? parsed.user.avatarUrl : "",
					createdAt: String(parsed.user.createdAt ?? ""),
				},
			};
		}
	} catch {
		// ignore corrupt storage
	}
	return { user: null, token: null };
}

function persistAuth(state: PersistedAuthState): void {
	try {
		if (!state.token || !state.user) {
			globalThis.localStorage?.removeItem?.(AUTH_STORAGE_KEY);
			return;
		}
		globalThis.localStorage?.setItem?.(AUTH_STORAGE_KEY, JSON.stringify(state));
	} catch {
		// ignore storage errors
	}
}

export function getUserInitials(user: Pick<AuthUser, "displayName" | "email">): string {
	const source = (user.displayName || user.email || "U").trim();
	const first = source[0];
	return first ? first.toUpperCase() : "U";
}

export function isValidAvatarSrc(url: string | null | undefined): boolean {
	if (!url) return false;
	const trimmed = url.trim();
	return (
		/^https?:\/\//i.test(trimmed) || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(trimmed)
	);
}

interface AuthResult {
	ok: boolean;
	error?: string;
}

interface UserAuthStoreState {
	user: AuthUser | null;
	token: string | null;
	authModalOpen: boolean;
	setAuthModalOpen: (open: boolean) => void;
	register: (
		input: { email: string; password: string; displayName?: string; avatarUrl?: string },
		options?: { baseUrl?: string; fetchFn?: typeof fetch },
	) => Promise<AuthResult>;
	login: (
		input: { email: string; password: string },
		options?: { baseUrl?: string; fetchFn?: typeof fetch },
	) => Promise<AuthResult>;
	updateProfile: (
		patch: { displayName?: string; avatarUrl?: string },
		options?: { baseUrl?: string; fetchFn?: typeof fetch },
	) => Promise<AuthResult>;
	refreshSession: (options?: { baseUrl?: string; fetchFn?: typeof fetch }) => Promise<void>;
	logout: (options?: { baseUrl?: string; fetchFn?: typeof fetch }) => Promise<void>;
}

const initial = loadPersistedAuth();

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
	try {
		return (await res.json()) as Record<string, unknown>;
	} catch {
		return {};
	}
}

export const useUserAuthStore = create<UserAuthStoreState>((set, get) => ({
	user: initial.user,
	token: initial.token,
	authModalOpen: false,

	setAuthModalOpen(open) {
		set({ authModalOpen: open });
	},

	async register(input, options = {}) {
		const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
		const fetchFn = options.fetchFn ?? fetch;
		try {
			const res = await fetchFn(`${baseUrl}/api/auth/register`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(input),
			});
			const data = await parseJsonSafe(res);
			if (!res.ok || !data.ok || typeof data.token !== "string" || !data.user) {
				return {
					ok: false,
					error: typeof data.error === "string" ? data.error : `注册失败 (HTTP ${res.status})`,
				};
			}
			const next = { token: data.token, user: data.user as AuthUser };
			persistAuth(next);
			set(next);
			return { ok: true };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : "网络请求失败" };
		}
	},

	async login(input, options = {}) {
		const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
		const fetchFn = options.fetchFn ?? fetch;
		try {
			const res = await fetchFn(`${baseUrl}/api/auth/login`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(input),
			});
			const data = await parseJsonSafe(res);
			if (!res.ok || !data.ok || typeof data.token !== "string" || !data.user) {
				return {
					ok: false,
					error: typeof data.error === "string" ? data.error : `登录失败 (HTTP ${res.status})`,
				};
			}
			const next = { token: data.token, user: data.user as AuthUser };
			persistAuth(next);
			set(next);
			return { ok: true };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : "网络请求失败" };
		}
	},

	async updateProfile(patch, options = {}) {
		const token = get().token;
		if (!token) return { ok: false, error: "请先登录" };
		const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
		const fetchFn = options.fetchFn ?? fetch;
		try {
			const res = await fetchFn(`${baseUrl}/api/auth/profile`, {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${token}`,
				},
				body: JSON.stringify(patch),
			});
			const data = await parseJsonSafe(res);
			if (!res.ok || !data.ok || !data.user) {
				return {
					ok: false,
					error: typeof data.error === "string" ? data.error : `更新资料失败 (HTTP ${res.status})`,
				};
			}
			const next = { token, user: data.user as AuthUser };
			persistAuth(next);
			set(next);
			return { ok: true };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : "网络请求失败" };
		}
	},

	async refreshSession(options = {}) {
		const token = get().token;
		if (!token) return;
		const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
		const fetchFn = options.fetchFn ?? fetch;
		try {
			const res = await fetchFn(`${baseUrl}/api/auth/me`, {
				method: "GET",
				headers: { Authorization: `Bearer ${token}` },
			});
			if (res.status === 401) {
				persistAuth({ user: null, token: null });
				set({ user: null, token: null });
				return;
			}
			if (!res.ok) return;
			const data = await parseJsonSafe(res);
			if (data.ok && data.user) {
				const next = { token, user: data.user as AuthUser };
				persistAuth(next);
				set(next);
			}
		} catch {
			// keep cached session when offline
		}
	},

	async logout(options = {}) {
		const token = get().token;
		const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
		const fetchFn = options.fetchFn ?? fetch;
		persistAuth({ user: null, token: null });
		set({ user: null, token: null });
		if (token) {
			try {
				await fetchFn(`${baseUrl}/api/auth/logout`, {
					method: "POST",
					headers: { Authorization: `Bearer ${token}` },
				});
			} catch {
				// ignore offline logout failures
			}
		}
	},
}));

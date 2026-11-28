import { describe, expect, it, vi } from "vitest";
import { checkLatestRelease, compareVersions } from "./update-checker";

function releaseResponse(payload: unknown, status = 200) {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: vi.fn().mockResolvedValue(payload),
	};
}

describe("compareVersions", () => {
	it("implements semantic version ordering for stable and prerelease builds", () => {
		expect(compareVersions("v2.0.0", "1.9.9")).toBeGreaterThan(0);
		expect(compareVersions("1.9.0", "1.9.0-rc.2")).toBeGreaterThan(0);
		expect(compareVersions("1.9.0-rc.10", "1.9.0-rc.2")).toBeGreaterThan(0);
		expect(compareVersions("1.9.0+build.2", "v1.9.0+build.1")).toBe(0);
	});

	it("preserves precision for oversized core identifiers", () => {
		expect(compareVersions("9007199254740993.0.0", "9007199254740992.0.0")).toBeGreaterThan(0);
	});

	it.each([
		"01.0.0",
		"1.02.0",
		"1.0.03",
		"1.0.0-rc.01",
	])("rejects leading-zero numeric identifiers in %s", (version) => {
		expect(() => compareVersions(version, "1.0.0")).toThrow("invalid semantic version");
	});
});

describe("checkLatestRelease", () => {
	it("reports a newer official stable release", async () => {
		const fetchLatest = vi.fn().mockResolvedValue(
			releaseResponse({
				version: "2.3.0",
				releaseUrl: "https://zhique.us.ci/download/win",
				draft: false,
				prerelease: false,
			}),
		);

		await expect(checkLatestRelease({ currentVersion: "2.2.2", fetchLatest })).resolves.toEqual({
			kind: "available",
			currentVersion: "2.2.2",
			latestVersion: "2.3.0",
			releaseUrl: "https://zhique.us.ci/download/win",
		});
		expect(fetchLatest).toHaveBeenCalledWith(
			"https://zhique.us.ci/api/releases/latest",
			expect.objectContaining({
				headers: expect.objectContaining({ Accept: "application/json" }),
			}),
		);
	});

	it("reports current when the installed version is equal or newer", async () => {
		const fetchLatest = vi.fn().mockResolvedValue(
			releaseResponse({
				version: "2.2.2",
				releaseUrl: "https://zhique.us.ci/download/win",
				draft: false,
				prerelease: false,
			}),
		);

		await expect(checkLatestRelease({ currentVersion: "2.2.3", fetchLatest })).resolves.toEqual({
			kind: "current",
			currentVersion: "2.2.3",
			latestVersion: "2.2.2",
		});
		await expect(checkLatestRelease({ currentVersion: "2.2.2", fetchLatest })).resolves.toEqual({
			kind: "current",
			currentVersion: "2.2.2",
			latestVersion: "2.2.2",
		});
	});

	it("forwards the cancellation signal", async () => {
		const fetchLatest = vi.fn().mockResolvedValue(
			releaseResponse({
				version: "2.2.2",
				releaseUrl: "https://zhique.us.ci/download/win",
				draft: false,
				prerelease: false,
			}),
		);
		const controller = new AbortController();

		await checkLatestRelease({
			currentVersion: "2.2.2",
			fetchLatest,
			signal: controller.signal,
		});

		expect(fetchLatest).toHaveBeenCalledWith(
			"https://zhique.us.ci/api/releases/latest",
			expect.objectContaining({ signal: controller.signal }),
		);
	});

	it.each([
		{ draft: true, prerelease: false },
		{ draft: false, prerelease: true },
	])("rejects draft and prerelease payloads on stable: %o", async ({ draft, prerelease }) => {
		const fetchLatest = vi.fn().mockResolvedValue(
			releaseResponse({
				version: "2.3.0",
				releaseUrl: "https://zhique.us.ci/download/win",
				draft,
				prerelease,
			}),
		);

		await expect(checkLatestRelease({ currentVersion: "2.2.2", fetchLatest })).rejects.toThrow(
			"invalid release feed response",
		);
	});

	it("rejects a release URL outside zhique.us.ci", async () => {
		const fetchLatest = vi.fn().mockResolvedValue(
			releaseResponse({
				version: "9.9.9",
				releaseUrl: "https://github.com/getopenscreen/openscreen/releases/tag/v9.9.9",
				draft: false,
				prerelease: false,
			}),
		);

		await expect(checkLatestRelease({ currentVersion: "2.2.2", fetchLatest })).rejects.toThrow(
			"untrusted release URL",
		);
	});

	it.each([
		"http://zhique.us.ci/download/win",
		"https://zhique.us.ci:8443/download/win",
		"https://evil-zhique.us.ci/download/win",
		"not-a-url",
	])("rejects an invalid official-domain URL: %s", async (releaseUrl) => {
		const fetchLatest = vi.fn().mockResolvedValue(
			releaseResponse({
				version: "9.9.9",
				releaseUrl,
				draft: false,
				prerelease: false,
			}),
		);

		await expect(checkLatestRelease({ currentVersion: "2.2.2", fetchLatest })).rejects.toThrow(
			"untrusted release URL",
		);
	});

	describe("on a release candidate", () => {
		const release = (version: string, prerelease: boolean) => ({
			version,
			releaseUrl: "https://zhique.us.ci/download/win",
			draft: false,
			prerelease,
		});
		const releases = [
			release("2.1.2", false),
			release("2.2.0-rc.2", true),
			release("2.2.0-rc.1", true),
		];

		it("offers the next RC from the release list", async () => {
			const fetchLatest = vi.fn().mockResolvedValue(releaseResponse(releases));

			await expect(
				checkLatestRelease({ currentVersion: "2.2.0-rc.1", fetchLatest }),
			).resolves.toEqual({
				kind: "available",
				currentVersion: "2.2.0-rc.1",
				latestVersion: "2.2.0-rc.2",
				releaseUrl: "https://zhique.us.ci/download/win",
			});
			expect(fetchLatest).toHaveBeenCalledWith(
				"https://zhique.us.ci/api/releases/latest",
				expect.anything(),
			);
		});

		it("offers the stable release that supersedes it", async () => {
			const fetchLatest = vi
				.fn()
				.mockResolvedValue(releaseResponse([release("2.2.0", false), ...releases]));

			await expect(
				checkLatestRelease({ currentVersion: "2.2.0-rc.2", fetchLatest }),
			).resolves.toMatchObject({ kind: "available", latestVersion: "2.2.0" });
		});

		it("reports current on the newest RC", async () => {
			const fetchLatest = vi.fn().mockResolvedValue(releaseResponse(releases));

			await expect(
				checkLatestRelease({ currentVersion: "2.2.0-rc.2", fetchLatest }),
			).resolves.toMatchObject({ kind: "current", latestVersion: "2.2.0-rc.2" });
		});

		it.each([
			[[]],
			[{ ...release("9.9.9", true), draft: true }],
			[[{ ...release("9.9.9", true), draft: true }]],
		])("rejects an empty list or draft response: %o", async (payload) => {
			const fetchLatest = vi.fn().mockResolvedValue(releaseResponse(payload));

			await expect(
				checkLatestRelease({ currentVersion: "2.2.0-rc.1", fetchLatest }),
			).rejects.toThrow("invalid release feed response");
		});
	});

	it("rejects unsuccessful or malformed feed responses", async () => {
		const unavailable = vi.fn().mockResolvedValue(releaseResponse({}, 503));
		await expect(
			checkLatestRelease({ currentVersion: "2.2.2", fetchLatest: unavailable }),
		).rejects.toThrow("Release check failed (503)");

		const malformed = vi.fn().mockResolvedValue(releaseResponse({ version: "2.3.0" }));
		await expect(
			checkLatestRelease({ currentVersion: "2.2.2", fetchLatest: malformed }),
		).rejects.toThrow("invalid release feed response");
	});
});

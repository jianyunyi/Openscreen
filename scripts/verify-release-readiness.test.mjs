import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	EXPECTED_PUBLISH_URL,
	parseLatestYml,
	REQUIRED_LICENSE_FILES,
	REQUIRED_WIN_NATIVE_FILES,
	verifyReleaseArtifacts,
} from "./verify-release-readiness.mjs";

const tempDirs = [];

function makeFakeRelease({ signedStatus = "Valid", corruptSha = false, wrongFeed = false } = {}) {
	const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "zhique-release-verify-"));
	tempDirs.push(rootDir);

	fs.writeFileSync(
		path.join(rootDir, "package.json"),
		JSON.stringify({ name: "openscreen", version: "2.2.2" }),
	);

	const releaseDir = path.join(rootDir, "release", "2.2.2");
	const unpackedDir = path.join(releaseDir, "win-unpacked");
	const resourcesDir = path.join(unpackedDir, "resources");
	fs.mkdirSync(resourcesDir, { recursive: true });

	const installerName = "纸雀.Setup.2.2.2-x64.exe";
	const installerPath = path.join(releaseDir, installerName);
	const payload = Buffer.from("MZ-fake-installer-binary-content");
	fs.writeFileSync(installerPath, payload);
	fs.writeFileSync(`${installerPath}.blockmap`, Buffer.from("fake-blockmap"));
	fs.writeFileSync(path.join(unpackedDir, "纸雀.exe"), Buffer.from("MZ-fake-app"));

	const realSha = crypto.createHash("sha512").update(payload).digest("base64");
	const sha = corruptSha ? "deadbeef==" : realSha;

	fs.writeFileSync(
		path.join(releaseDir, "latest.yml"),
		[
			"version: 2.2.2",
			"files:",
			`  - url: ${installerName}`,
			`    sha512: ${sha}`,
			`    size: ${payload.length}`,
			`path: ${installerName}`,
			`sha512: ${sha}`,
			"releaseDate: '2026-11-28T06:00:00.000Z'",
		].join("\n"),
	);

	fs.writeFileSync(
		path.join(resourcesDir, "app-update.yml"),
		`provider: generic\nurl: ${wrongFeed ? "https://example.invalid/feed" : EXPECTED_PUBLISH_URL}\n`,
	);

	for (const rel of [...REQUIRED_LICENSE_FILES, ...REQUIRED_WIN_NATIVE_FILES]) {
		const target = path.join(resourcesDir, rel);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, "stub");
	}
	fs.writeFileSync(
		path.join(resourcesDir, "electron/native/bin/win32-x64/avcodec-61.dll"),
		"stub-dll",
	);

	return {
		rootDir,
		releaseDir,
		signatureInspector: () => ({ status: signedStatus, subject: "CN=Test", checked: true }),
	};
}

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

describe("verifyReleaseArtifacts", () => {
	it("passes when installer hash, blockmap, updater url, native bins, and signature are valid", () => {
		const { rootDir, releaseDir, signatureInspector } = makeFakeRelease();
		const res = verifyReleaseArtifacts({
			rootDir,
			releaseDir,
			requireSigned: true,
			signatureInspector,
		});
		expect(res.ok).toBe(true);
		expect(res.errors).toEqual([]);
	});

	it("fails hard on SHA-512 tampering or wrong updater URL", () => {
		const badHash = makeFakeRelease({ corruptSha: true });
		const r1 = verifyReleaseArtifacts({ ...badHash, requireSigned: false });
		expect(r1.ok).toBe(false);
		expect(r1.errors.some((e) => e.includes("SHA-512 mismatch"))).toBe(true);

		const badUrl = makeFakeRelease({ wrongFeed: true });
		const r2 = verifyReleaseArtifacts({ ...badUrl, requireSigned: false });
		expect(r2.ok).toBe(false);
		expect(r2.errors.some((e) => e.includes("app-update.yml"))).toBe(true);
	});

	it("warns on unsigned build by default but blocks when --require-signed is enabled", () => {
		const unsigned = makeFakeRelease({ signedStatus: "NotSigned" });
		const warnRes = verifyReleaseArtifacts({ ...unsigned, requireSigned: false });
		expect(warnRes.ok).toBe(true);
		expect(warnRes.warnings.length).toBeGreaterThan(0);

		const strictRes = verifyReleaseArtifacts({ ...unsigned, requireSigned: true });
		expect(strictRes.ok).toBe(false);
		expect(strictRes.errors.some((e) => e.includes("Unsigned"))).toBe(true);
	});

	it("parses latest.yml fields cleanly", () => {
		const parsed = parseLatestYml(
			"version: 2.2.2\nfiles:\n  - url: app.exe\n    sha512: abc=\n    size: 123\npath: app.exe\nsha512: abc=\n",
		);
		expect(parsed.version).toBe("2.2.2");
		expect(parsed.firstFile).toEqual({ url: "app.exe", sha512: "abc=", size: 123 });
	});
});

#!/usr/bin/env node
/**
 * 纸雀 (ZhiQue) 公网发布就绪校验脚本
 *
 * 检查项：
 *   1. release/<version>/latest.yml 与安装包实际大小、SHA-512、.blockmap 一致性
 *   2. win-unpacked/resources/app-update.yml 更新源指向（https://zhique.us.ci/releases）
 *   3. Windows 原生核心组件与开源许可文件完整性
 *   4. Windows Authenticode 代码签名状态（支持 --require-signed 硬门禁）
 *   5. 可选 --check-remote：校验线上 zhique.us.ci 更新源与版本一致性及模型 CDN 可达性
 *
 * 用法：
 *   node scripts/verify-release-readiness.mjs
 *   node scripts/verify-release-readiness.mjs --require-signed
 *   node scripts/verify-release-readiness.mjs --check-remote
 */

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, "..");

export const EXPECTED_PUBLISH_URL = "https://zhique.us.ci/releases";

export const REQUIRED_WIN_NATIVE_FILES = [
	"electron/native/bin/win32-x64/compositor_view.node",
	"electron/native/bin/win32-x64/wgc-capture.exe",
	"electron/native/bin/win32-x64/cursor-sampler.exe",
	"electron/native/bin/win32-x64/whisper-stt-server.exe",
	"electron/native/bin/win32-x64/ffmpeg-shared.exe",
	"electron/native/bin/win32-x64/onnxruntime.dll",
];

export const REQUIRED_LICENSE_FILES = [
	"LICENSE",
	"THIRD-PARTY-NOTICES.md",
	"THIRD-PARTY-LICENSES.txt",
];

/** 解析 electron-builder 生成的 latest.yml 关键字段 */
export function parseLatestYml(rawContent) {
	const stripQuotes = (v) => v.trim().replace(/^['"]|['"]$/g, "");
	const readScalar = (key) => {
		const m = rawContent.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
		return m ? stripQuotes(m[1]) : "";
	};
	const urlMatch = rawContent.match(/^\s*-\s*url:\s*(.+)$/m);
	const fileShaMatch = rawContent.match(/^\s{4}sha512:\s*(.+)$/m);
	const fileSizeMatch = rawContent.match(/^\s{4}size:\s*(\d+)$/m);
	const sizeRaw = readScalar("size");

	return {
		version: readScalar("version"),
		path: readScalar("path"),
		sha512: readScalar("sha512"),
		size: sizeRaw ? Number(sizeRaw) : Number.NaN,
		releaseDate: readScalar("releaseDate"),
		firstFile: {
			url: urlMatch ? stripQuotes(urlMatch[1]) : "",
			sha512: fileShaMatch ? stripQuotes(fileShaMatch[1]) : "",
			size: fileSizeMatch ? Number(fileSizeMatch[1]) : Number.NaN,
		},
	};
}

/** 计算文件 SHA-512 Base64 摘要与精确字节大小 */
export function computeSha512Base64(filePath) {
	const buf = fs.readFileSync(filePath);
	return {
		sha512: crypto.createHash("sha512").update(buf).digest("base64"),
		size: buf.length,
	};
}

/** 查询 Windows 可执行文件 / 安装包的 Authenticode 签名状态 */
export function inspectWindowsSignature(targetPath) {
	if (process.platform !== "win32") {
		return { status: "UnsupportedPlatform", subject: "", checked: false };
	}
	const escaped = targetPath.replace(/'/g, "''");
	const psScript = `$sig = Get-AuthenticodeSignature -LiteralPath '${escaped}'; [pscustomobject]@{ status = [string]$sig.Status; subject = if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { '' } } | ConvertTo-Json -Compress`;
	const res = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
		encoding: "utf8",
		windowsHide: true,
	});
	if (res.status !== 0 || !res.stdout.trim()) {
		return { status: "CheckFailed", subject: res.stderr?.trim() ?? "", checked: false };
	}
	try {
		const parsed = JSON.parse(res.stdout.trim());
		return {
			status: String(parsed.status || "Unknown"),
			subject: String(parsed.subject || ""),
			checked: true,
		};
	} catch {
		return { status: "ParseFailed", subject: res.stdout.trim(), checked: false };
	}
}

/** 校验本地发布目录与打包产物是否满足上线门禁 */
export function verifyReleaseArtifacts({
	rootDir = DEFAULT_ROOT,
	appVersion,
	releaseDir,
	requireSigned = false,
	signatureInspector = inspectWindowsSignature,
} = {}) {
	const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
	const version = appVersion ?? pkg.version;
	const resolvedReleaseDir = releaseDir ?? path.join(rootDir, "release", version);
	const errors = [];
	const warnings = [];

	const latestYmlPath = path.join(resolvedReleaseDir, "latest.yml");
	if (!fs.existsSync(latestYmlPath)) {
		errors.push(`Missing latest.yml: ${latestYmlPath}`);
		return { ok: false, version, releaseDir: resolvedReleaseDir, errors, warnings, details: {} };
	}

	const latest = parseLatestYml(fs.readFileSync(latestYmlPath, "utf8"));
	if (latest.version !== version) {
		errors.push(`latest.yml version (${latest.version}) != package.json version (${version})`);
	}
	if (!latest.path) {
		errors.push("latest.yml missing installer path");
	}

	const installerPath = path.join(resolvedReleaseDir, latest.path);
	const blockmapPath = `${installerPath}.blockmap`;
	if (!fs.existsSync(installerPath)) {
		errors.push(`Missing NSIS installer: ${installerPath}`);
	} else {
		const actual = computeSha512Base64(installerPath);
		if (actual.sha512 !== latest.sha512 || actual.sha512 !== latest.firstFile.sha512) {
			errors.push(
				`SHA-512 mismatch for ${latest.path}: latest.yml=${latest.sha512}, actual=${actual.sha512}`,
			);
		}
		if (
			actual.size !== latest.firstFile.size ||
			(Number.isFinite(latest.size) && actual.size !== latest.size)
		) {
			errors.push(`Size mismatch for ${latest.path}: actual=${actual.size}`);
		}
	}

	if (!fs.existsSync(blockmapPath) || fs.statSync(blockmapPath).size === 0) {
		errors.push(`Missing or empty differential blockmap: ${blockmapPath}`);
	}

	const unpackedDir = path.join(resolvedReleaseDir, "win-unpacked");
	const resourcesDir = path.join(unpackedDir, "resources");
	const appUpdateYmlPath = path.join(resourcesDir, "app-update.yml");
	if (!fs.existsSync(appUpdateYmlPath)) {
		errors.push(`Missing app-update.yml in unpacked resources: ${appUpdateYmlPath}`);
	} else {
		const updateCfg = fs.readFileSync(appUpdateYmlPath, "utf8");
		if (!updateCfg.includes("provider: generic") || !updateCfg.includes(EXPECTED_PUBLISH_URL)) {
			errors.push(
				`app-update.yml does not target expected feed (${EXPECTED_PUBLISH_URL}): ${appUpdateYmlPath}`,
			);
		}
	}

	for (const rel of [...REQUIRED_LICENSE_FILES, ...REQUIRED_WIN_NATIVE_FILES]) {
		const fullPath = path.join(resourcesDir, rel);
		if (!fs.existsSync(fullPath)) {
			errors.push(`Missing packaged resource: ${rel}`);
		}
	}

	const binDir = path.join(resourcesDir, "electron/native/bin/win32-x64");
	if (fs.existsSync(binDir)) {
		const hasAvCodec = fs.readdirSync(binDir).some((name) => /^avcodec-.*\.dll$/i.test(name));
		if (!hasAvCodec) {
			errors.push("Missing packaged avcodec-*.dll in win32-x64 native bin directory");
		}
	}

	const mainExe = path.join(unpackedDir, "纸雀.exe");
	if (!fs.existsSync(mainExe)) {
		errors.push(`Missing unpacked main executable: ${mainExe}`);
	}

	const signatures = {};
	for (const [label, target] of [
		["installer", installerPath],
		["appExe", mainExe],
	]) {
		if (!fs.existsSync(target)) continue;
		const sig = signatureInspector(target);
		signatures[label] = sig;
		if (sig.status !== "Valid") {
			const msg = `Unsigned or untrusted Windows binary (${label}: ${path.basename(target)}, status=${sig.status})`;
			if (requireSigned) {
				errors.push(msg);
			} else {
				warnings.push(`${msg} — configure CSC_LINK & CSC_KEY_PASSWORD before GA distribution`);
			}
		}
	}

	return {
		ok: errors.length === 0,
		version,
		releaseDir: resolvedReleaseDir,
		latest,
		installerPath,
		blockmapPath,
		signatures,
		errors,
		warnings,
	};
}

/** 校验远程线上服务与更新源同步情况 */
export async function checkRemoteEndpoints(localLatest) {
	const results = { ok: true, errors: [], warnings: [], health: null, remoteLatest: null };

	try {
		const healthRes = await fetch("https://zhique.us.ci/api/health");
		if (!healthRes.ok) {
			results.errors.push(`Health check failed: HTTP ${healthRes.status}`);
		} else {
			results.health = await healthRes.json();
			if (!results.health?.signingReady || !results.health?.aiGatewayReady) {
				results.errors.push(`Cloud service degraded: ${JSON.stringify(results.health)}`);
			}
		}
	} catch (err) {
		results.errors.push(
			`Health check unreachable: ${err instanceof Error ? err.message : String(err)}`,
		);
	}

	try {
		const feedRes = await fetch(`${EXPECTED_PUBLISH_URL}/latest.yml`);
		if (!feedRes.ok) {
			results.errors.push(`Remote feed unreachable: HTTP ${feedRes.status}`);
		} else {
			const remoteLatest = parseLatestYml(await feedRes.text());
			results.remoteLatest = remoteLatest;
			if (localLatest && remoteLatest.sha512 !== localLatest.sha512) {
				results.warnings.push(
					`Remote latest.yml differs from local build (remote sha512=${remoteLatest.sha512.slice(0, 12)}..., local sha512=${localLatest.sha512.slice(0, 12)}...). Sync staged feed before publishing!`,
				);
			}
		}
	} catch (err) {
		results.errors.push(
			`Remote feed check failed: ${err instanceof Error ? err.message : String(err)}`,
		);
	}

	try {
		const modelRes = await fetch("https://zhique.us.ci/models/ggml-small-q8_0.bin", {
			method: "HEAD",
		});
		if (!modelRes.ok) {
			results.warnings.push(`Whisper model CDN returned HTTP ${modelRes.status}`);
		}
	} catch (err) {
		results.warnings.push(
			`Whisper model CDN check failed: ${err instanceof Error ? err.message : String(err)}`,
		);
	}

	results.ok = results.errors.length === 0;
	return results;
}

async function main() {
	const args = new Set(process.argv.slice(2));
	const requireSigned = args.has("--require-signed");
	const checkRemote = args.has("--check-remote");
	const jsonOutput = args.has("--json");

	const report = verifyReleaseArtifacts({ requireSigned });
	let remoteReport = null;
	if (checkRemote) {
		remoteReport = await checkRemoteEndpoints(report.latest);
		report.errors.push(...remoteReport.errors);
		report.warnings.push(...remoteReport.warnings);
		report.ok = report.errors.length === 0;
	}

	if (jsonOutput) {
		console.log(JSON.stringify({ ...report, remote: remoteReport }, null, 2));
	} else {
		console.log(`[release-verify] version=${report.version} dir=${report.releaseDir}`);
		console.log(`[release-verify] signatures=${JSON.stringify(report.signatures)}`);
		for (const w of report.warnings) console.warn(`[WARN] ${w}`);
		for (const e of report.errors) console.error(`[ERROR] ${e}`);
		console.log(`[release-verify] status=${report.ok ? "PASS" : "FAIL"}`);
	}

	if (!report.ok) process.exit(1);
}

const isEntrypoint =
	process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
	void main();
}

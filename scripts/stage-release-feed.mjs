#!/usr/bin/env node
/**
 * 纸雀 (ZhiQue) 自动更新静态源打包与清单生成工具
 *
 * 在打包完成后生成 release/<version>/feed/ 目录：
 *   - latest.yml
 *   - 纸雀.Setup.<version>-x64.exe
 *   - 纸雀.Setup.<version>-x64.exe.blockmap
 *   - upload-manifest.json（包含 SHA-512、字节大小与 Cloudflare R2 同步指令）
 *
 * 用法：
 *   node scripts/stage-release-feed.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	computeSha512Base64,
	EXPECTED_PUBLISH_URL,
	verifyReleaseArtifacts,
} from "./verify-release-readiness.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function main() {
	const report = verifyReleaseArtifacts({ rootDir: ROOT, requireSigned: false });
	if (!report.ok) {
		for (const err of report.errors) console.error(`[ERROR] ${err}`);
		process.exit(1);
	}

	const feedDir = path.join(report.releaseDir, "feed");
	fs.mkdirSync(feedDir, { recursive: true });

	const installerName = path.basename(report.installerPath);
	const blockmapName = path.basename(report.blockmapPath);
	const filesToCopy = [
		{
			name: "latest.yml",
			src: path.join(report.releaseDir, "latest.yml"),
			contentType: "text/yaml; charset=utf-8",
		},
		{
			name: installerName,
			src: report.installerPath,
			contentType: "application/vnd.microsoft.portable-executable",
		},
		{ name: blockmapName, src: report.blockmapPath, contentType: "application/octet-stream" },
	];

	const stagedFiles = filesToCopy.map((entry) => {
		const dst = path.join(feedDir, entry.name);
		fs.copyFileSync(entry.src, dst);
		const meta = computeSha512Base64(dst);
		// Worker (cloud/src/index.js) resolves /releases/<file> directly from the R2 bucket root.
		const r2Key = entry.name;
		return {
			name: entry.name,
			r2Key,
			contentType: entry.contentType,
			size: meta.size,
			sha512: meta.sha512,
			wranglerCommand: `npx wrangler r2 object put zhique-releases/${r2Key} --file="${dst}" --content-type="${entry.contentType}" --remote`,
		};
	});

	const manifest = {
		version: report.version,
		publishUrl: EXPECTED_PUBLISH_URL,
		generatedAt: new Date().toISOString(),
		signed:
			report.signatures.installer?.status === "Valid" &&
			report.signatures.appExe?.status === "Valid",
		warnings: report.warnings,
		files: stagedFiles,
	};

	const manifestPath = path.join(feedDir, "upload-manifest.json");
	fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
	console.log(`[stage-feed] staged ${stagedFiles.length} release artifacts in ${feedDir}`);
	console.log(`[stage-feed] manifest written to ${manifestPath}`);
}

main();

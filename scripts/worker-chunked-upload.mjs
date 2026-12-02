#!/usr/bin/env node
/**
 * Fast, resilient chunked upload to Cloudflare R2 via Worker's native R2 binding.
 * - Each chunk is 5MB
 * - 25s timeout per chunk with 8 retries
 * - Progress file cached to disk so it resumes seamlessly if interrupted
 */

import { existsSync, readFileSync, statSync, writeFileSync } from "fs";

const [, , localFile, r2Key, explicitContentType] = process.argv;
if (!localFile || !r2Key) {
	console.error("Usage: node worker-chunked-upload.mjs <localFile> <r2Key> [contentType]");
	process.exit(1);
}

const TOKEN = process.env.R2_UPLOAD_TOKEN || process.env.UPLOAD_TOKEN;
if (!TOKEN) {
	console.error("Missing R2_UPLOAD_TOKEN or UPLOAD_TOKEN environment variable");
	process.exit(1);
}
const CONTENT_TYPE =
	explicitContentType ||
	(r2Key.endsWith(".yml") || r2Key.endsWith(".yaml")
		? "text/yaml; charset=utf-8"
		: r2Key.endsWith(".exe")
			? "application/vnd.microsoft.portable-executable"
			: "application/octet-stream");
const BASE_URL = process.env.WORKER_URL || "https://zhique.us.ci";
const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB
const PROGRESS_FILE = `${localFile}.upload-progress.json`;

async function sleep(ms) {
	return new Promise((r) => setTimeout(r, ms));
}

async function requestWithRetry(url, options, maxRetries = 8) {
	for (let attempt = 1; attempt <= maxRetries; attempt++) {
		try {
			const res = await fetch(url, {
				...options,
				signal: AbortSignal.timeout(25000), // 25s timeout
			});
			if (res.ok) {
				return await res.json();
			}
			const text = await res.text();
			throw new Error(`HTTP ${res.status}: ${text}`);
		} catch (err) {
			if (attempt === maxRetries) throw err;
			console.warn(
				`\n    ⚠️ Attempt ${attempt} failed: ${err.message}. Retrying in ${attempt * 1.5}s...`,
			);
			await sleep(attempt * 1500);
		}
	}
}

async function main() {
	const stat = statSync(localFile);
	const totalSize = stat.size;
	const numParts = Math.ceil(totalSize / CHUNK_SIZE);

	if (totalSize <= CHUNK_SIZE) {
		console.log(
			`[r2-put] Uploading ${localFile} (${totalSize} bytes) → ${r2Key} (${CONTENT_TYPE})`,
		);
		const putUrl = `${BASE_URL}/api/internal/r2-upload?action=put&key=${encodeURIComponent(r2Key)}`;
		const res = await requestWithRetry(putUrl, {
			method: "PUT",
			headers: {
				Authorization: `Bearer ${TOKEN}`,
				"Content-Type": CONTENT_TYPE,
			},
			body: readFileSync(localFile),
		});
		if (!res.ok) throw new Error(`Put failed: ${JSON.stringify(res)}`);
		console.log(`🎉 Upload Complete! Key=${res.key} ETag=${res.etag}`);
		return;
	}

	console.log(`\n========================================`);
	console.log(`🚀 ZhiQue R2 Resumable Chunked Upload`);
	console.log(`File: ${localFile}`);
	console.log(`Size: ${(totalSize / 1024 / 1024).toFixed(2)} MB (${totalSize} bytes)`);
	console.log(`Target Key: ${r2Key}`);
	console.log(`Parts: ${numParts} × 5MB`);
	console.log(`Worker Endpoint: ${BASE_URL}`);
	console.log(`========================================\n`);

	let progress = { uploadId: null, parts: [] };
	if (existsSync(PROGRESS_FILE)) {
		try {
			progress = JSON.parse(readFileSync(PROGRESS_FILE, "utf-8"));
			if (progress.parts?.length > 0 && progress.uploadId) {
				console.log(
					`🔄 Found cached session: ${progress.parts.length}/${numParts} parts already uploaded!`,
				);
			}
		} catch {
			progress = { uploadId: null, parts: [] };
		}
	}

	// 1. Create or resume session
	let uploadId = progress.uploadId;
	if (!uploadId) {
		console.log(`[1/3] Initiating multipart upload...`);
		const createUrl = `${BASE_URL}/api/internal/r2-upload?action=create&key=${encodeURIComponent(r2Key)}`;
		const createRes = await requestWithRetry(createUrl, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${TOKEN}`,
				"Content-Type": CONTENT_TYPE,
			},
		});
		if (!createRes.ok || !createRes.uploadId) {
			throw new Error(`Failed to create upload: ${JSON.stringify(createRes)}`);
		}
		uploadId = createRes.uploadId;
		progress.uploadId = uploadId;
		progress.parts = [];
		writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2));
		console.log(`  ✓ Upload session active. UploadId: ${uploadId.slice(0, 16)}...\n`);
	} else {
		console.log(`[1/3] Resuming upload session: ${uploadId.slice(0, 16)}...\n`);
	}

	// 2. Upload Parts
	console.log(`[2/3] Uploading parts (1..${numParts})...`);
	const buffer = readFileSync(localFile);
	const uploadedMap = new Map(progress.parts.map((p) => [p.partNumber, p.etag]));

	for (let i = 0; i < numParts; i++) {
		const partNumber = i + 1;
		if (uploadedMap.has(partNumber)) {
			console.log(`  [${partNumber}/${numParts}] Skipped (already uploaded ✓)`);
			continue;
		}

		const start = i * CHUNK_SIZE;
		const end = Math.min(start + CHUNK_SIZE, totalSize);
		const chunk = buffer.subarray(start, end);
		const chunkSizeMb = (chunk.byteLength / 1024 / 1024).toFixed(2);
		const pct = (((i + 1) / numParts) * 100).toFixed(1);

		process.stdout.write(
			`  [${partNumber}/${numParts}] Uploading chunk (${chunkSizeMb} MB, ${pct}%)... `,
		);

		const partUrl = `${BASE_URL}/api/internal/r2-upload?action=part&key=${encodeURIComponent(r2Key)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`;
		const partRes = await requestWithRetry(partUrl, {
			method: "PUT",
			headers: {
				Authorization: `Bearer ${TOKEN}`,
				"Content-Type": "application/octet-stream",
			},
			body: chunk,
		});

		if (!partRes.ok || !partRes.etag) {
			throw new Error(`Part ${partNumber} failed: ${JSON.stringify(partRes)}`);
		}

		uploadedMap.set(partNumber, partRes.etag);
		progress.parts = Array.from(uploadedMap.entries())
			.map(([num, etag]) => ({ partNumber: num, etag }))
			.sort((a, b) => a.partNumber - b.partNumber);
		writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2));
		console.log(`✓ etag: ${partRes.etag}`);
	}

	console.log(`\n  All ${numParts} parts confirmed!\n`);

	// 3. Complete
	console.log(`[3/3] Completing multipart upload...`);
	const completeUrl = `${BASE_URL}/api/internal/r2-upload?action=complete&key=${encodeURIComponent(r2Key)}&uploadId=${encodeURIComponent(uploadId)}`;
	const completeRes = await requestWithRetry(completeUrl, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${TOKEN}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ parts: progress.parts }),
	});

	if (!completeRes.ok) {
		throw new Error(`Complete failed: ${JSON.stringify(completeRes)}`);
	}

	console.log(`\n🎉 Upload Complete!`);
	console.log(`Key: ${completeRes.key}`);
	console.log(`Size: ${completeRes.size} bytes`);
	console.log(`ETag: ${completeRes.etag}`);

	// Clean progress file
	try {
		const { unlinkSync } = await import("fs");
		unlinkSync(PROGRESS_FILE);
	} catch {
		// Ignore cleanup failure when progress file is already removed
	}
}

main().catch((err) => {
	console.error("\n❌ Upload failed:", err);
	process.exit(1);
});

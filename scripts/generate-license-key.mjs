#!/usr/bin/env node
/**
 * 纸雀 (ZhiQue) 离线 Ed25519 激活码签发工具
 *
 * 用法：
 *   ZHIQUE_PRIVATE_KEY_SEED_HEX=<64-hex-seed> node scripts/generate-license-key.mjs --plan lifetime --user "vip-001"
 *   ZHIQUE_PRIVATE_KEY_SEED_HEX=<64-hex-seed> node scripts/generate-license-key.mjs --plan pro --days 365 --user "order-10086"
 *   ZHIQUE_PRIVATE_KEY_SEED_HEX=<64-hex-seed> node scripts/generate-license-key.mjs --demo
 *
 * 说明：
 *   - 激活码格式：ZQ1-<base64url(payload)>.<base64url(ed25519_signature)>
 *   - 客户端仅内置 32 字节 Ed25519 公钥（位于 src/lib/commercial/license.ts），
 *     离线即可完成验签，无需联网，也无法在没有私钥的情况下伪造。
 *   - 私钥种子必须通过环境变量 ZHIQUE_PRIVATE_KEY_SEED_HEX 或显式参数传入，代码库不保留生产私钥。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

function resolveSeedHex(explicitSeedHex) {
	const seedHex = String(explicitSeedHex || process.env.ZHIQUE_PRIVATE_KEY_SEED_HEX || "").trim();
	if (!/^[0-9a-fA-F]{64}$/.test(seedHex)) {
		throw new Error("Missing valid 64-hex-char ZHIQUE_PRIVATE_KEY_SEED_HEX environment variable");
	}
	return seedHex;
}

function buildKeyPairFromSeed(seedHex) {
	const seed = Buffer.from(seedHex, "hex");
	if (seed.length !== 32) {
		throw new Error("Ed25519 seed must be exactly 32 bytes (64 hex chars)");
	}
	// PKCS#8 Ed25519 private key ASN.1 prefix (RFC 8410)
	const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
	const privateKey = crypto.createPrivateKey({
		key: Buffer.concat([pkcs8Prefix, seed]),
		format: "der",
		type: "pkcs8",
	});
	const publicKey = crypto.createPublicKey(privateKey);
	const spkiDer = publicKey.export({ format: "der", type: "spki" });
	// Raw 32-byte Ed25519 public key is the last 32 bytes of SPKI DER
	const rawPublicKey = spkiDer.subarray(spkiDer.length - 32);
	return { privateKey, publicKey, rawPublicKeyHex: rawPublicKey.toString("hex") };
}

export function signLicenseKey({ plan = "pro", user = "seed-user", days = null, seedHex }) {
	const resolvedSeedHex = resolveSeedHex(seedHex);
	const { privateKey, rawPublicKeyHex } = buildKeyPairFromSeed(resolvedSeedHex);
	const now = Date.now();
	const payload = {
		v: 1,
		p: plan, // "pro" | "lifetime"
		u: user,
		i: now,
		...(days && Number.isFinite(days) && days > 0
			? { e: now + Math.round(days * 86400 * 1000) }
			: {}),
	};
	const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
	const sig = crypto.sign(null, Buffer.from(payloadB64, "utf8"), privateKey);
	const sigB64 = sig.toString("base64url");
	return {
		licenseKey: `ZQ1-${payloadB64}.${sigB64}`,
		payload,
		rawPublicKeyHex,
	};
}

function parseArgs(argv) {
	const args = { plan: "pro", user: "vip-user", days: 365, demo: false };
	for (let i = 0; i < argv.length; i += 1) {
		const a = argv[i];
		if (a === "--demo") args.demo = true;
		else if (a === "--plan" && argv[i + 1]) args.plan = argv[++i];
		else if (a === "--user" && argv[i + 1]) args.user = argv[++i];
		else if (a === "--days" && argv[i + 1]) args.days = Number(argv[++i]);
	}
	return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
	const opts = parseArgs(process.argv.slice(2));
	if (opts.demo) {
		const proYear = signLicenseKey({ plan: "pro", user: "seed-pro-001", days: 365 });
		const lifetime = signLicenseKey({ plan: "lifetime", user: "founder-001", days: null });
		console.log("Public Key (Hex):", proYear.rawPublicKeyHex);
		console.log("\n[1] 年度 Pro 激活码 (365天):");
		console.log(proYear.licenseKey);
		console.log("\n[2] 终身旗舰版激活码 (永久有效):");
		console.log(lifetime.licenseKey);
	} else {
		const days = opts.plan === "lifetime" ? null : opts.days;
		const res = signLicenseKey({ plan: opts.plan, user: opts.user, days });
		console.log(res.licenseKey);
	}
}

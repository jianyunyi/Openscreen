import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { signLicenseKey } from "../../../scripts/generate-license-key.mjs";
import {
	BRAND_WATERMARK_TEXT,
	ED25519_PUBLIC_KEY_HEX,
	FREE_DAILY_AI_LIMIT,
	getLicenseRemainingDays,
	isWithinOfflineGrace,
	OFFLINE_GRACE_PERIOD_MS,
	setTestOnlineVerifierForVitest,
	setTestPublicKeyHexForVitest,
	useCommercialStore,
	verifyLicenseKeyOffline,
	withCommercialWatermark,
} from "./license";

const TEST_SIGNING_SEED_HEX = "11".repeat(32);

describe("commercial license & paywall engine (纸雀)", () => {
	beforeEach(() => {
		useCommercialStore.getState().deactivateLicense();
		useCommercialStore.getState().refreshQuota(true);
		setTestOnlineVerifierForVitest(null);
		const probe = signLicenseKey({
			plan: "pro",
			user: "probe",
			days: 7,
			seedHex: TEST_SIGNING_SEED_HEX,
		});
		setTestPublicKeyHexForVitest(probe.rawPublicKeyHex);
	});

	afterEach(() => {
		setTestOnlineVerifierForVitest(null);
		setTestPublicKeyHexForVitest(null);
	});

	it("verifies valid Ed25519-signed Pro and Lifetime keys offline and strips whitespace", async () => {
		const pro = signLicenseKey({
			plan: "pro",
			user: "user-101",
			days: 30,
			seedHex: TEST_SIGNING_SEED_HEX,
		});
		const resPro = await verifyLicenseKeyOffline(
			`  ${pro.licenseKey.slice(0, 20)}\n${pro.licenseKey.slice(20)}  `,
		);
		expect(resPro.valid).toBe(true);
		expect(resPro.payload?.p).toBe("pro");
		expect(resPro.payload?.u).toBe("user-101");
		expect(getLicenseRemainingDays(resPro.payload)).toBe(30);

		const lifetime = signLicenseKey({
			plan: "lifetime",
			user: "founder-1",
			days: null,
			seedHex: TEST_SIGNING_SEED_HEX,
		});
		const resLife = await verifyLicenseKeyOffline(lifetime.licenseKey);
		expect(resLife.valid).toBe(true);
		expect(resLife.payload?.p).toBe("lifetime");
		expect(resLife.payload?.e).toBeUndefined();
		expect(getLicenseRemainingDays(resLife.payload)).toBeNull();
	});

	it("rejects keys signed by a non-production key, tampered signatures, malformed keys, and expired keys", async () => {
		const { licenseKey } = signLicenseKey({
			plan: "pro",
			user: "user-101",
			days: 30,
			seedHex: TEST_SIGNING_SEED_HEX,
		});
		// Against real production public key, test-seed key must be rejected
		const resWrongSigner = await verifyLicenseKeyOffline(
			licenseKey,
			Date.now(),
			ED25519_PUBLIC_KEY_HEX,
		);
		expect(resWrongSigner.valid).toBe(false);

		const tampered = `${licenseKey.slice(0, -4)}AAAA`;
		const resTampered = await verifyLicenseKeyOffline(tampered);
		expect(resTampered.valid).toBe(false);

		const resMalformed = await verifyLicenseKeyOffline("INVALID-KEY");
		expect(resMalformed.valid).toBe(false);

		// Verify expiry check by passing a future `nowMs` 40 days ahead
		const futureNow = Date.now() + 40 * 86400 * 1000;
		const resExpired = await verifyLicenseKeyOffline(licenseKey, futureNow);
		expect(resExpired.valid).toBe(false);
		expect(resExpired.error).toContain("过期");
	});

	it("enforces 5 daily AI turns on Free tier and unlocks unlimited turns on Pro activation", async () => {
		const store = useCommercialStore.getState();
		expect(store.isPro).toBe(false);

		for (let i = 0; i < FREE_DAILY_AI_LIMIT; i += 1) {
			expect(useCommercialStore.getState().canUseAiTurn()).toBe(true);
			const step = useCommercialStore.getState().consumeAiTurn();
			expect(step.allowed).toBe(true);
			expect(step.remaining).toBe(FREE_DAILY_AI_LIMIT - (i + 1));
		}

		// 6th attempt on Free tier is blocked
		expect(useCommercialStore.getState().canUseAiTurn()).toBe(false);
		expect(useCommercialStore.getState().consumeAiTurn().allowed).toBe(false);

		// Activate Pro key -> immediately unlocks AI turns
		const { licenseKey } = signLicenseKey({
			plan: "lifetime",
			user: "vip",
			days: null,
			seedHex: TEST_SIGNING_SEED_HEX,
		});
		const act = await useCommercialStore.getState().activateLicense(licenseKey);
		expect(act.valid).toBe(true);
		expect(useCommercialStore.getState().isPro).toBe(true);
		expect(useCommercialStore.getState().canUseAiTurn()).toBe(true);
		expect(useCommercialStore.getState().consumeAiTurn().allowed).toBe(true);

		// If an active license expires while the app is open, ensureLicenseValid revokes Pro state
		useCommercialStore.setState({
			licensePayload: { v: 1, p: "pro", u: "expired-user", i: 1000, e: Date.now() - 1000 },
		});
		expect(useCommercialStore.getState().ensureLicenseValid()).toBe(false);
		expect(useCommercialStore.getState().isPro).toBe(false);
	});

	it("injects bottom-right brand watermark on Free tier and skips on Pro tier", () => {
		const dummyScene = {
			annotations: [],
		} as unknown as Parameters<typeof withCommercialWatermark>[0];
		const clips = [
			{
				screenPath: "F:/demo.mp4",
				webcamPath: "",
				sourceStartSec: 0,
				sourceEndSec: 12,
				webcamOffsetSec: 0,
				hasAudio: true,
			},
		];

		const freeScene = withCommercialWatermark(dummyScene, clips, false);
		expect(freeScene.annotations).toHaveLength(1);
		expect(freeScene.annotations?.[0].text?.content).toBe(BRAND_WATERMARK_TEXT);
		expect(freeScene.annotations?.[0].space).toBe("frame");

		const proScene = withCommercialWatermark(dummyScene, clips, true);
		expect(proScene.annotations).toHaveLength(0);
	});

	it("blocks offline initial activation and revokes Pro once 7-day offline grace expires", async () => {
		const { licenseKey } = signLicenseKey({
			plan: "lifetime",
			user: "offline-tester",
			days: null,
			seedHex: TEST_SIGNING_SEED_HEX,
		});

		// Simulating hosts block / offline during initial activation must fail
		setTestOnlineVerifierForVitest(async () => ({
			checked: false,
			valid: false,
			status: "network_error",
			error: "无法连接至授权核验服务器",
		}));
		const blocked = await useCommercialStore.getState().activateLicense(licenseKey);
		expect(blocked.valid).toBe(false);
		expect(useCommercialStore.getState().isPro).toBe(false);

		// Simulating max_devices_reached propagates status cleanly
		setTestOnlineVerifierForVitest(async () => ({
			checked: true,
			valid: false,
			status: "max_devices_reached",
			error: "超出设备上限",
		}));
		const maxDev = await useCommercialStore.getState().activateLicense(licenseKey);
		expect(maxDev.valid).toBe(false);
		expect(maxDev.status).toBe("max_devices_reached");

		// Online activation succeeds and records lastOnlineVerifiedAt within 7-day grace
		setTestOnlineVerifierForVitest(async () => ({ checked: true, valid: true }));
		const ok = await useCommercialStore.getState().activateLicense(licenseKey);
		expect(ok.valid).toBe(true);
		expect(useCommercialStore.getState().isPro).toBe(true);
		expect(isWithinOfflineGrace(useCommercialStore.getState().lastOnlineVerifiedAt)).toBe(true);
		expect(useCommercialStore.getState().ensureLicenseValid()).toBe(true);

		// Moving lastOnlineVerifiedAt beyond 7 days revokes Pro via ensureLicenseValid()
		useCommercialStore.setState({
			lastOnlineVerifiedAt: Date.now() - OFFLINE_GRACE_PERIOD_MS - 60_000,
		});
		expect(useCommercialStore.getState().ensureLicenseValid()).toBe(false);
		expect(useCommercialStore.getState().isPro).toBe(false);
	});
});

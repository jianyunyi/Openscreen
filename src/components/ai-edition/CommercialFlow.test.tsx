// @vitest-environment jsdom
import "@testing-library/jest-dom";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/contexts/I18nContext";
import { setTestPublicKeyHexForVitest, useCommercialStore } from "@/lib/commercial/license";
import { signLicenseKey } from "../../../scripts/generate-license-key.mjs";
import { CommercialLicenseModal } from "./CommercialLicenseModal";

vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
		info: vi.fn(),
		warning: vi.fn(),
	},
}));

const TEST_SIGNING_SEED_HEX = "22".repeat(32);

describe("CommercialLicenseModal & Pro Activation UI Flow", () => {
	let sampleProKey = "";

	beforeEach(() => {
		const generated = signLicenseKey({
			plan: "pro",
			user: "seed-pro-001",
			days: 7,
			seedHex: TEST_SIGNING_SEED_HEX,
		});
		sampleProKey = generated.licenseKey;
		setTestPublicKeyHexForVitest(generated.rawPublicKeyHex);
		useCommercialStore.getState().deactivateLicense();
		useCommercialStore.getState().setActivateModalOpen(true);
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		setTestPublicKeyHexForVitest(null);
		localStorage.removeItem("openscreen-locale");
	});

	it("speaks English under the en locale", () => {
		localStorage.setItem("openscreen-locale", "en");
		render(
			<I18nProvider>
				<CommercialLicenseModal />
			</I18nProvider>,
		);
		expect(screen.getByText("ZhiQue Pro & License Activation")).toBeInTheDocument();
		expect(screen.getByText("ZhiQue Free")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Activate/ })).toBeInTheDocument();
	});

	it("opens the Stripe checkout page from the purchase button", () => {
		localStorage.setItem("openscreen-locale", "zh-CN");
		const openExternalUrl = vi.fn().mockResolvedValue(undefined);
		window.electronAPI = { openExternalUrl } as unknown as typeof window.electronAPI;
		render(
			<I18nProvider>
				<CommercialLicenseModal />
			</I18nProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: /购买授权/ }));
		expect(openExternalUrl).toHaveBeenCalledWith("https://zhique.us.ci/checkout.html");
		window.electronAPI = undefined;
	});

	it("renders Free tier comparison and upgrades to Pro when a valid ZQ1 key is submitted", async () => {
		localStorage.setItem("openscreen-locale", "zh-CN");
		render(
			<I18nProvider>
				<CommercialLicenseModal />
			</I18nProvider>,
		);

		expect(screen.getByText("纸雀 Pro 会员与授权激活")).toBeInTheDocument();
		expect(screen.getByText("纸雀 免费体验版")).toBeInTheDocument();

		const input = screen.getByLabelText(/输入离线激活码/);
		fireEvent.change(input, { target: { value: sampleProKey } });
		fireEvent.click(screen.getByRole("button", { name: /立即激活/ }));

		await waitFor(() => {
			expect(useCommercialStore.getState().isPro).toBe(true);
			expect(useCommercialStore.getState().plan).toBe("pro");
		});
	});

	it("claims an instant 7-day Pro trial in-app and activates it", async () => {
		localStorage.setItem("openscreen-locale", "zh-CN");
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({
				ok: true,
				json: async () => ({ ok: true, licenseKey: sampleProKey }),
			}),
		);
		render(
			<I18nProvider>
				<CommercialLicenseModal />
			</I18nProvider>,
		);

		fireEvent.click(screen.getByRole("button", { name: /应用内直领 7 天体验/ }));
		fireEvent.change(screen.getByPlaceholderText(/输入邮箱或微信/), {
			target: { value: "creator@example.com" },
		});
		fireEvent.click(screen.getByRole("button", { name: /领取并激活/ }));

		await waitFor(() => {
			expect(useCommercialStore.getState().isPro).toBe(true);
			expect(useCommercialStore.getState().licenseKey).toBe(sampleProKey);
		});
	});

	it("recovers a purchased lifetime license by order ID and contact email", async () => {
		localStorage.setItem("openscreen-locale", "zh-CN");
		const lifetimeKey = signLicenseKey({
			plan: "lifetime",
			user: "vip@example.com",
			days: null,
			seedHex: TEST_SIGNING_SEED_HEX,
		}).licenseKey;
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({
				ok: true,
				json: async () => ({ ok: true, licenseKey: lifetimeKey }),
			}),
		);
		render(
			<I18nProvider>
				<CommercialLicenseModal />
			</I18nProvider>,
		);

		fireEvent.click(screen.getByRole("button", { name: /订单号找回激活码/ }));
		fireEvent.change(screen.getByPlaceholderText(/支付订单号/), {
			target: { value: "AFD-20261127-888" },
		});
		fireEvent.change(screen.getByPlaceholderText(/下单邮箱/), {
			target: { value: "vip@example.com" },
		});
		fireEvent.click(screen.getByRole("button", { name: /找回并激活/ }));

		await waitFor(() => {
			expect(useCommercialStore.getState().isPro).toBe(true);
			expect(useCommercialStore.getState().plan).toBe("lifetime");
		});
	});
});

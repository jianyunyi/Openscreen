export interface SignedLicenseKeyResult {
	licenseKey: string;
	payload: {
		v: number;
		p: "pro" | "lifetime";
		u: string;
		i: number;
		e?: number;
	};
	rawPublicKeyHex: string;
}

export function signLicenseKey(options: {
	plan?: "pro" | "lifetime";
	user?: string;
	days?: number | null;
	seedHex?: string;
}): SignedLicenseKeyResult;

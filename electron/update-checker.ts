const LATEST_RELEASE_API = "https://zhique.us.ci/api/releases/latest";
const OFFICIAL_RELEASE_HOST = "zhique.us.ci";

interface ReleaseResponse {
	ok: boolean;
	status: number;
	json(): Promise<unknown>;
}

type FetchLatestRelease = (
	url: string,
	init: {
		headers: Record<string, string>;
		signal?: AbortSignal;
	},
) => Promise<ReleaseResponse>;

interface ParsedVersion {
	major: bigint;
	minor: bigint;
	patch: bigint;
	prerelease: string[];
	normalized: string;
}

function parseVersion(value: string): ParsedVersion {
	const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
		value.trim(),
	);
	if (!match) throw new Error(`invalid semantic version: ${value}`);
	const prerelease = match[4]?.split(".") ?? [];
	const coreIdentifiers = [match[1], match[2], match[3]];
	if (
		[...coreIdentifiers, ...prerelease].some(
			(identifier) => /^\d+$/.test(identifier) && identifier.length > 1 && identifier[0] === "0",
		)
	) {
		throw new Error(`invalid semantic version: ${value}`);
	}
	const major = BigInt(match[1]);
	const minor = BigInt(match[2]);
	const patch = BigInt(match[3]);
	const core = `${major}.${minor}.${patch}`;
	return {
		major,
		minor,
		patch,
		prerelease,
		normalized: prerelease.length > 0 ? `${core}-${prerelease.join(".")}` : core,
	};
}

function comparePrerelease(left: string[], right: string[]): number {
	if (left.length === 0 || right.length === 0) {
		return left.length === right.length ? 0 : left.length === 0 ? 1 : -1;
	}
	for (let i = 0; i < Math.max(left.length, right.length); i++) {
		const a = left[i];
		const b = right[i];
		if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? -1 : 1;
		if (a === b) continue;
		const aNumeric = /^\d+$/.test(a);
		const bNumeric = /^\d+$/.test(b);
		if (aNumeric && bNumeric) return BigInt(a) > BigInt(b) ? 1 : -1;
		if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
		return a > b ? 1 : -1;
	}
	return 0;
}

export function compareVersions(left: string, right: string): number {
	const a = parseVersion(left);
	const b = parseVersion(right);
	for (const key of ["major", "minor", "patch"] as const) {
		if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1;
	}
	return comparePrerelease(a.prerelease, b.prerelease);
}

function officialReleaseUrl(value: string): string {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error("untrusted release URL");
	}
	if (url.protocol !== "https:" || url.hostname !== OFFICIAL_RELEASE_HOST || url.port !== "") {
		throw new Error("untrusted release URL");
	}
	return url.toString();
}

export type UpdateCheckResult =
	| {
			kind: "available";
			currentVersion: string;
			latestVersion: string;
			releaseUrl: string;
	  }
	| {
			kind: "current";
			currentVersion: string;
			latestVersion: string;
	  };

interface Release {
	version: string;
	releaseUrl: string;
}

function asRelease(payload: unknown, allowPrerelease: boolean): Release {
	const fields = payload as Record<string, unknown>;
	const rawVersion = typeof fields?.version === "string" ? fields.version : fields?.tag_name;
	const rawUrl = typeof fields?.releaseUrl === "string" ? fields.releaseUrl : fields?.html_url;
	if (
		typeof payload !== "object" ||
		payload === null ||
		typeof rawVersion !== "string" ||
		typeof rawUrl !== "string" ||
		fields.draft !== false ||
		(allowPrerelease ? typeof fields.prerelease !== "boolean" : fields.prerelease !== false)
	) {
		throw new Error("invalid release feed response");
	}
	return { version: rawVersion, releaseUrl: rawUrl };
}

function newestRelease(payload: unknown): Release {
	if (!Array.isArray(payload) || payload.length === 0) {
		throw new Error("invalid release feed response");
	}
	return payload
		.map((entry) => asRelease(entry, true))
		.reduce((newest, release) =>
			compareVersions(release.version, newest.version) > 0 ? release : newest,
		);
}

export async function checkLatestRelease(options: {
	currentVersion: string;
	fetchLatest: FetchLatestRelease;
	signal?: AbortSignal;
}): Promise<UpdateCheckResult> {
	const current = parseVersion(options.currentVersion);
	const onPrerelease = current.prerelease.length > 0;
	const response = await options.fetchLatest(LATEST_RELEASE_API, {
		headers: {
			Accept: "application/json",
		},
		...(options.signal ? { signal: options.signal } : {}),
	});
	if (!response.ok) throw new Error(`Release check failed (${response.status})`);

	const payload = await response.json();
	const release = Array.isArray(payload)
		? newestRelease(payload)
		: asRelease(payload, onPrerelease);
	const latest = parseVersion(release.version);
	const comparison = compareVersions(latest.normalized, current.normalized);
	if (comparison <= 0) {
		return {
			kind: "current",
			currentVersion: current.normalized,
			latestVersion: latest.normalized,
		};
	}

	return {
		kind: "available",
		currentVersion: current.normalized,
		latestVersion: latest.normalized,
		releaseUrl: officialReleaseUrl(release.releaseUrl),
	};
}

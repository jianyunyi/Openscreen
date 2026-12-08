import { COMMERCIAL_API_BASE_URL } from "@/lib/commercial/license";
import { type AxcutDocument, parseDocumentFile } from "./schema";

export interface CloudProjectSummary {
	projectId: string;
	title: string;
	updatedAt: string;
	size: number;
}

export interface CloudSyncOptions {
	baseUrl?: string;
	fetchFn?: typeof fetch;
}

function normalizeLicenseToken(licenseKey: string): string {
	const token = licenseKey.replace(/\s+/g, "");
	if (!token.startsWith("ZQ1-")) {
		throw new Error("云同步需要有效的 Pro / 终身版激活码（ZQ1- 开头）");
	}
	return token;
}

function normalizeProjectId(projectId: string): string {
	const clean = projectId.trim();
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(clean)) {
		throw new Error("无效的工程 ID");
	}
	return clean;
}

async function readSyncError(res: Response, fallback: string): Promise<string> {
	try {
		const data = (await res.json()) as { error?: unknown };
		if (typeof data?.error === "string" && data.error.trim()) {
			return data.error;
		}
	} catch {
		// Ignore non-JSON error bodies
	}
	return `${fallback} (HTTP ${res.status})`;
}

export async function listCloudProjects(
	licenseKey: string,
	options: CloudSyncOptions = {},
): Promise<CloudProjectSummary[]> {
	const token = normalizeLicenseToken(licenseKey);
	const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
	const fetchFn = options.fetchFn ?? fetch;
	const res = await fetchFn(`${baseUrl}/api/projects/sync`, {
		method: "GET",
		headers: {
			Authorization: `Bearer ${token}`,
		},
	});
	if (!res.ok) {
		throw new Error(await readSyncError(res, "获取云端工程列表失败"));
	}
	const payload = (await res.json()) as { projects?: unknown };
	return Array.isArray(payload.projects) ? (payload.projects as CloudProjectSummary[]) : [];
}

export async function uploadCloudProject(
	licenseKey: string,
	projectId: string,
	document: AxcutDocument,
	options: CloudSyncOptions = {},
): Promise<CloudProjectSummary> {
	const token = normalizeLicenseToken(licenseKey);
	const cleanId = normalizeProjectId(projectId);
	const validated = parseDocumentFile(document);
	const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
	const fetchFn = options.fetchFn ?? fetch;
	const res = await fetchFn(`${baseUrl}/api/projects/sync/${encodeURIComponent(cleanId)}`, {
		method: "PUT",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(validated),
	});
	if (!res.ok) {
		throw new Error(await readSyncError(res, "上传云端工程失败"));
	}
	const payload = (await res.json()) as CloudProjectSummary;
	return {
		projectId: payload.projectId ?? cleanId,
		title: payload.title ?? validated.project.title,
		updatedAt: payload.updatedAt ?? validated.project.updatedAt,
		size: Number(payload.size ?? 0),
	};
}

export async function downloadCloudProject(
	licenseKey: string,
	projectId: string,
	options: CloudSyncOptions = {},
): Promise<AxcutDocument> {
	const token = normalizeLicenseToken(licenseKey);
	const cleanId = normalizeProjectId(projectId);
	const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
	const fetchFn = options.fetchFn ?? fetch;
	const res = await fetchFn(`${baseUrl}/api/projects/sync/${encodeURIComponent(cleanId)}`, {
		method: "GET",
		headers: {
			Authorization: `Bearer ${token}`,
		},
	});
	if (!res.ok) {
		throw new Error(await readSyncError(res, "下载云端工程失败"));
	}
	const raw = (await res.json()) as unknown;
	return parseDocumentFile(raw);
}

export async function deleteCloudProject(
	licenseKey: string,
	projectId: string,
	options: CloudSyncOptions = {},
): Promise<void> {
	const token = normalizeLicenseToken(licenseKey);
	const cleanId = normalizeProjectId(projectId);
	const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
	const fetchFn = options.fetchFn ?? fetch;
	const res = await fetchFn(`${baseUrl}/api/projects/sync/${encodeURIComponent(cleanId)}`, {
		method: "DELETE",
		headers: {
			Authorization: `Bearer ${token}`,
		},
	});
	if (!res.ok) {
		throw new Error(await readSyncError(res, "删除云端工程失败"));
	}
}

import { COMMERCIAL_API_BASE_URL } from "@/lib/commercial/license";
import {
	parseStylePresetFile,
	type StylePresetAppearance,
	type StylePresetFile,
	type StylePresetTemplateMeta,
	serializeStylePresetFile,
} from "./stylePresets";

export interface MarketTemplateEntry {
	id: string;
	name: string;
	category: string;
	tags: string[];
	downloads: number;
	createdAt: string;
}

export interface MarketRequestOptions {
	baseUrl?: string;
	fetchFn?: typeof fetch;
}

export interface FetchMarketTemplatesOptions extends MarketRequestOptions {
	category?: string;
	query?: string;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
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

export async function fetchMarketTemplates(
	options: FetchMarketTemplatesOptions = {},
): Promise<MarketTemplateEntry[]> {
	const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
	const fetchFn = options.fetchFn ?? fetch;
	const params = new URLSearchParams();
	if (options.category?.trim()) {
		params.set("category", options.category.trim());
	}
	if (options.query?.trim()) {
		params.set("q", options.query.trim());
	}
	const qs = params.toString();
	const url = `${baseUrl}/api/templates${qs ? `?${qs}` : ""}`;
	const res = await fetchFn(url, { method: "GET" });
	if (!res.ok) {
		throw new Error(await readErrorMessage(res, "获取模板市场列表失败"));
	}
	const payload = (await res.json()) as { templates?: unknown };
	return Array.isArray(payload.templates) ? (payload.templates as MarketTemplateEntry[]) : [];
}

export async function downloadMarketTemplate(
	id: string,
	options: MarketRequestOptions = {},
): Promise<StylePresetFile> {
	const cleanId = id.trim();
	if (!/^[A-Za-z0-9_-]{4,64}$/.test(cleanId)) {
		throw new Error("无效的模板 ID");
	}
	const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
	const fetchFn = options.fetchFn ?? fetch;
	const res = await fetchFn(`${baseUrl}/api/templates/${encodeURIComponent(cleanId)}`, {
		method: "GET",
	});
	if (!res.ok) {
		throw new Error(await readErrorMessage(res, "下载模板失败"));
	}
	const raw = (await res.json()) as unknown;
	return parseStylePresetFile(raw);
}

export async function publishMarketTemplate(
	input: {
		name: string;
		appearance: StylePresetAppearance;
		template?: StylePresetTemplateMeta;
	},
	options: MarketRequestOptions = {},
): Promise<MarketTemplateEntry> {
	const baseUrl = (options.baseUrl ?? COMMERCIAL_API_BASE_URL).replace(/\/+$/, "");
	const fetchFn = options.fetchFn ?? fetch;
	const serialized = serializeStylePresetFile(input);
	const res = await fetchFn(`${baseUrl}/api/templates/publish`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: serialized,
	});
	if (!res.ok) {
		throw new Error(await readErrorMessage(res, "发布模板失败"));
	}
	const payload = (await res.json()) as { template?: MarketTemplateEntry };
	if (!payload.template) {
		throw new Error("服务端未返回模板元数据");
	}
	return payload.template;
}

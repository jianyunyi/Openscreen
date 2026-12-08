import { describe, expect, it, vi } from "vitest";
import {
	deleteCloudProject,
	downloadCloudProject,
	listCloudProjects,
	uploadCloudProject,
} from "./cloudSync";
import { createEmptyDocument } from "./schema";

const SAMPLE_TOKEN = "ZQ1-testPayload.testSig";

describe("cloudSync", () => {
	it("rejects missing or non-ZQ1 license tokens before calling fetch", async () => {
		const mockFetch = vi.fn();
		await expect(listCloudProjects("invalid-key", { fetchFn: mockFetch })).rejects.toThrow("ZQ1-");
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it("lists cloud projects with Bearer authorization", async () => {
		const mockFetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					ok: true,
					projects: [
						{
							projectId: "proj-1",
							title: "产品演示录屏",
							updatedAt: "2026-12-08T12:00:00.000Z",
							size: 2048,
						},
					],
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);

		const projects = await listCloudProjects(SAMPLE_TOKEN, {
			baseUrl: "https://example.workers.dev",
			fetchFn: mockFetch,
		});

		expect(mockFetch).toHaveBeenCalledWith("https://example.workers.dev/api/projects/sync", {
			method: "GET",
			headers: { Authorization: `Bearer ${SAMPLE_TOKEN}` },
		});
		expect(projects).toHaveLength(1);
		expect(projects[0].title).toBe("产品演示录屏");
	});

	it("uploads, downloads, and deletes a validated AxcutDocument", async () => {
		const doc = createEmptyDocument({
			projectId: "proj-sync-1",
			title: "发布会剪辑",
			createdAt: "2026-12-08T12:00:00.000Z",
		});

		const uploadFetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					ok: true,
					projectId: "proj-sync-1",
					title: "发布会剪辑",
					updatedAt: "2026-12-08T12:01:00.000Z",
					size: 512,
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);
		const summary = await uploadCloudProject(SAMPLE_TOKEN, "proj-sync-1", doc, {
			baseUrl: "https://example.workers.dev",
			fetchFn: uploadFetch,
		});
		expect(summary.projectId).toBe("proj-sync-1");
		expect(uploadFetch).toHaveBeenCalledTimes(1);

		const downloadFetch = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(doc), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const downloaded = await downloadCloudProject(SAMPLE_TOKEN, "proj-sync-1", {
			baseUrl: "https://example.workers.dev",
			fetchFn: downloadFetch,
		});
		expect(downloaded.project.id).toBe("proj-sync-1");
		expect(downloaded.project.title).toBe("发布会剪辑");

		const deleteFetch = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ ok: true, projectId: "proj-sync-1" }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
		await expect(
			deleteCloudProject(SAMPLE_TOKEN, "proj-sync-1", {
				baseUrl: "https://example.workers.dev",
				fetchFn: deleteFetch,
			}),
		).resolves.toBeUndefined();
	});
});

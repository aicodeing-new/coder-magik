import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	MockHealthyWildWorkspaceProxy,
	MockPrimaryWorkspaceProxy,
} from "#/testHelpers/entities";
import { useProxyLatency } from "./useProxyLatency";

vi.unmock("#/contexts/useProxyLatency");

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	localStorage.clear();
});

it("keeps the healthy relay result when the first probe fails", async () => {
	const proxies = [MockPrimaryWorkspaceProxy, MockHealthyWildWorkspaceProxy];
	const slow = Promise.withResolvers<Response>();
	const probe = vi
		.fn<typeof fetch>()
		.mockRejectedValueOnce(new TypeError("Failed to fetch"))
		.mockReturnValueOnce(slow.promise);
	vi.stubGlobal("fetch", probe);
	vi.spyOn(performance, "getEntriesByName").mockReturnValue([]);
	const { result } = renderHook(() => useProxyLatency(proxies));
	await waitFor(() => expect(probe).toHaveBeenCalledTimes(2));
	expect(result.current.loaded).toBe(false);
	expect(probe.mock.calls[1][1]).toMatchObject({
		credentials: "omit",
		headers: { "X-Latency-Check": "true" },
	});
	slow.resolve(new Response("OK"));
	await waitFor(() => expect(result.current.loaded).toBe(true));
	expect(Object.keys(result.current.proxyLatencies)).toEqual([proxies[1].id]);
});

it("clears a cached measurement when its refresh fails", async () => {
	const proxy = MockPrimaryWorkspaceProxy;
	const proxies = [proxy];
	localStorage.setItem(
		"workspace-proxy-latencies",
		JSON.stringify({
			[proxy.id]: [
				{ at: new Date(Date.now() - 1000), accurate: true, latencyMS: 12 },
			],
		}),
	);
	const probe = vi
		.fn<typeof fetch>()
		.mockResolvedValue(new Response(null, { status: 503 }));
	vi.stubGlobal("fetch", probe);
	const { result } = renderHook(() => useProxyLatency(proxies));
	await waitFor(() => expect(result.current.loaded).toBe(true));
	expect(result.current.proxyLatencies[proxy.id]?.latencyMS).toBe(12);
	expect(probe).not.toHaveBeenCalled();
	act(() => {
		result.current.refetch();
	});
	await waitFor(() =>
		expect(result.current.proxyLatencies[proxy.id]).toBeUndefined(),
	);
	expect(
		JSON.parse(localStorage.getItem("workspace-proxy-latencies") ?? "{}"),
	).not.toHaveProperty(proxy.id);
});

import { useEffect, useReducer, useState } from "react";
import type { Region } from "#/api/typesGenerated";
import { generateRandomBase64String } from "#/utils/random";

const proxyIntervalSeconds = 30; // seconds

export type ProxyLatencyReport = {
	// accurate identifies if the latency was calculated using the
	// PerformanceResourceTiming API. If this is false, then the
	// latency is calculated using the total duration of the request
	// and will be off by a good margin.
	accurate: boolean;
	latencyMS: number;
	// at is when the latency was recorded.
	at: Date;
	/**
	 * nextHopProtocol can determine if HTTP/2 is being used.
	 * https://developer.mozilla.org/docs/Web/API/PerformanceResourceTiming/nextHopProtocol
	 */
	nextHopProtocol?: string;
};

type ProxyLatencyAction = {
	proxyID: string;
	// cached indicates if the latency was loaded from a cache (local storage)
	cached: boolean;
	report: ProxyLatencyReport;
};

const proxyLatenciesReducer = (
	state: Record<string, ProxyLatencyReport>,
	action: ProxyLatencyAction | { proxyID: string },
): Record<string, ProxyLatencyReport> => {
	if (!("report" in action)) {
		const next = { ...state };
		delete next[action.proxyID];
		return next;
	}
	return {
		...state,
		[action.proxyID]: action.report,
	};
};

export const useProxyLatency = (
	proxies?: readonly Region[],
): {
	// Refetch can be called to refetch the proxy latencies.
	// Until the new values are loaded, the old values will still be used.
	refetch: () => Date;
	proxyLatencies: Record<string, ProxyLatencyReport>;
	// loaded signals all latency requests have completed. Once set to true, this will not change.
	// Latencies at this point should be loaded from local storage, and updated asynchronously as needed.
	// If local storage has updated latencies, then this will be set to true with 0 actual network requests.
	// The loaded latencies will all be from the cache.
	loaded: boolean;
} => {
	// maxStoredLatencies is the maximum number of latencies to store per proxy in local storage.
	let maxStoredLatencies = 1;
	// The reason we pull this from local storage is so for development purposes, a user can manually
	// set a larger number to collect data in their normal usage. This data can later be analyzed to come up
	// with some better magic numbers.
	const maxStoredLatenciesVar = localStorage.getItem(
		"workspace-proxy-latencies-max",
	);
	if (maxStoredLatenciesVar) {
		maxStoredLatencies = Number(maxStoredLatenciesVar);
	}

	const [proxyLatencies, dispatchProxyLatencies] = useReducer(
		proxyLatenciesReducer,
		{},
	);

	// This latestFetchRequest is used to trigger a refetch of the proxy latencies.
	const [latestFetchRequest, setLatestFetchRequest] = useState(
		// The initial state is the current time minus the interval. Any proxies that have a latency after this
		// in the cache are still valid.
		new Date(Date.now() - proxyIntervalSeconds * 1000).toISOString(),
	);

	const [loaded, setLoaded] = useState(false);

	// Refetch will always set the latestFetchRequest to the current time, making all the cached latencies
	// stale and triggering a refetch of all proxies in the list.
	const refetch = () => {
		const d = new Date();
		setLatestFetchRequest(d.toISOString());
		return d;
	};

	// Only run latency updates when the proxies change.
	useEffect(() => {
		if (!proxies) {
			return;
		}

		const storedLatencies = loadStoredLatencies();

		const controller = new AbortController();
		const signal = AbortSignal.any([
			controller.signal,
			AbortSignal.timeout(10_000),
		]);
		const requests = proxies.map(async (proxy) => {
			// Only run the latency check on healthy proxies.
			if (!proxy.healthy) {
				return;
			}

			// Do not run latency checks if a cached check exists below the latestFetchRequest Date.
			// This prevents fetching latencies too often.
			// 1. Fetch the latest stored latency for the given proxy.
			// 2. If the latest latency is after the latestFetchRequest, then skip the latency check.
			if (storedLatencies?.[proxy.id] && storedLatencies[proxy.id].length > 0) {
				const fetchRequestDate = new Date(latestFetchRequest);
				const latest = storedLatencies[proxy.id].reduce((prev, next) =>
					prev.at > next.at ? prev : next,
				);

				if (latest && latest.at > fetchRequestDate) {
					// dispatch the cached latency. This latency already went through the
					// guard logic below, so we can just dispatch it again directly.
					dispatchProxyLatencies({
						proxyID: proxy.id,
						cached: true,
						report: latest,
					});
					return;
				}
			}

			// Add a random query param to the url to make sure we don't get a cached response.
			// This is important in case there is some caching layer between us and the proxy.
			const url = new URL(
				`/latency-check?cache_bust=${generateRandomBase64String(6)}`,
				proxy.path_app_url,
			);
			const started = performance.now();
			const response = await fetch(url, {
				credentials: "omit",
				headers: { "X-Latency-Check": "true" },
				signal,
			});
			if (!response.ok) {
				throw new Error(`Latency check returned HTTP ${response.status}`);
			}
			await response.arrayBuffer();
			if (signal.aborted) {
				return;
			}
			// Resource timing excludes DNS and TLS setup when the relay permits it.
			const timing = performance
				.getEntriesByName(url.href, "resource")
				.find(
					(entry): entry is PerformanceResourceTiming =>
						entry instanceof PerformanceResourceTiming &&
						entry.requestStart > 0 &&
						entry.responseStart >= entry.requestStart,
				);
			const update = {
				proxyID: proxy.id,
				cached: false,
				report: {
					latencyMS: timing
						? timing.responseStart - timing.requestStart
						: performance.now() - started,
					accurate: Boolean(timing),
					nextHopProtocol: timing?.nextHopProtocol,
					at: new Date(),
				},
			};
			dispatchProxyLatencies(update);
			updateStoredLatencies(update);
		});
		void Promise.allSettled(requests).then((results) => {
			if (!controller.signal.aborted) {
				const failed = results.flatMap((result, i) =>
					result.status === "rejected" ? [proxies[i].id] : [],
				);
				for (const proxyID of failed) {
					dispatchProxyLatencies({ proxyID });
				}
				garbageCollectStoredLatencies(proxies, maxStoredLatencies, failed);
				setLoaded(true);
			}
		});
		return () => controller.abort();
	}, [proxies, latestFetchRequest, maxStoredLatencies]);

	return {
		proxyLatencies,
		refetch,
		loaded,
	};
};

// Local storage functions

// loadStoredLatencies will load the stored latencies from local storage.
// Latencies are stored in local storage to minimize the impact of outliers.
// If a single request is slow, we want to omit that latency check, and go with
// a more accurate latency check.
const loadStoredLatencies = (): Record<string, ProxyLatencyReport[]> => {
	const str = localStorage.getItem("workspace-proxy-latencies");
	if (!str) {
		return {};
	}

	return JSON.parse(str, (key, value) => {
		// By default json loads dates as strings. We want to convert them back to 'Date's.
		if (key === "at") {
			return new Date(value);
		}
		return value;
	});
};

const updateStoredLatencies = (action: ProxyLatencyAction): void => {
	const latencies = loadStoredLatencies();
	const reports = latencies[action.proxyID] || [];

	reports.push(action.report);
	latencies[action.proxyID] = reports;
	localStorage.setItem("workspace-proxy-latencies", JSON.stringify(latencies));
};

// garbageCollectStoredLatencies will remove any latencies that are older then 1 week or latencies of proxies
// that no longer exist. This is intended to keep the size of local storage down.
const garbageCollectStoredLatencies = (
	regions: readonly Region[],
	maxStored: number,
	failed: string[],
): void => {
	const latencies = loadStoredLatencies();
	for (const proxyID of failed) {
		delete latencies[proxyID];
	}
	const now = Date.now();
	const cleaned = cleanupLatencies(
		latencies,
		regions,
		new Date(now),
		maxStored,
	);

	localStorage.setItem("workspace-proxy-latencies", JSON.stringify(cleaned));
};

const cleanupLatencies = (
	stored: Record<string, ProxyLatencyReport[]>,
	regions: readonly Region[],
	now: Date,
	maxStored: number,
): Record<string, ProxyLatencyReport[]> => {
	for (const [proxyId, reports] of Object.entries(stored)) {
		if (!regions.find((region) => region.id === proxyId)) {
			delete stored[proxyId];
			continue;
		}
		const nowMS = now.getTime();
		stored[proxyId] = reports.filter((report) => {
			// Only keep the reports that are less then 1 week old.
			return new Date(report.at).getTime() > nowMS - 1000 * 60 * 60 * 24 * 7;
		});
		// Only keep the 5 latest
		stored[proxyId] = stored[proxyId].slice(-1 * maxStored);
	}
	return stored;
};

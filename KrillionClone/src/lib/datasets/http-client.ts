import type { FetchLike, SleepLike } from "./types";

export const DEFAULT_USER_AGENT =
  "LKrillionDatasetSync/1.0 (+https://lkrillion.app; dev@lkrillion.local)";

export const DEFAULT_HOST_INTERVALS_MS: Record<string, number> = {
  "query.wikidata.org": 1500,
  "musicbrainz.org": 1100,
  "api.jikan.moe": 1100,
  "wikimedia.org": 500,
  "graphql.anilist.co": 600,
  "pokeapi.co": 250,
};

export interface HttpClientOptions {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  minHostIntervalMs?: number;
  hostIntervalsMs?: Record<string, number>;
  userAgent?: string;
  fetchImpl?: FetchLike;
  sleepImpl?: SleepLike;
  nowImpl?: () => number;
}

export class HttpRequestError extends Error {
  readonly status?: number;
  readonly url: string;
  readonly attempts: number;

  constructor(message: string, url: string, attempts: number, status?: number) {
    super(message);
    this.name = "HttpRequestError";
    this.url = url;
    this.attempts = attempts;
    this.status = status;
  }
}

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getDefaultUserAgent(): string {
  return process.env.DATASET_USER_AGENT?.trim() || DEFAULT_USER_AGENT;
}

export function parseRetryAfterMs(
  retryAfterHeader: string | null,
  nowMs: number,
  maxCapMs = 30_000
): number | null {
  if (!retryAfterHeader) return null;
  const trimmed = retryAfterHeader.trim();
  if (!trimmed) return null;

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.min(maxCapMs, Math.max(0, Math.round(seconds * 1000)));
  }

  const targetMs = Date.parse(trimmed);
  if (!Number.isNaN(targetMs)) {
    return Math.min(maxCapMs, Math.max(0, targetMs - nowMs));
  }

  return null;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "unknown";
  }
}

function mergeHeaders(
  initHeaders: HeadersInit | undefined,
  userAgent: string,
  defaultAccept = "application/json"
): Headers {
  const headers = new Headers(initHeaders);
  if (!headers.has("user-agent")) {
    headers.set("User-Agent", userAgent);
  }
  if (!headers.has("accept")) {
    headers.set("Accept", defaultAccept);
  }
  return headers;
}

export interface HttpClient {
  request(url: string, init?: RequestInit, overrideOpts?: HttpClientOptions): Promise<Response>;
  fetchJson<T>(url: string, init?: RequestInit, overrideOpts?: HttpClientOptions): Promise<T>;
}

export function createHttpClient(baseOpts: HttpClientOptions = {}): HttpClient {
  const lastRequestByHost = new Map<string, number>();

  async function request(
    url: string,
    init: RequestInit = {},
    overrideOpts: HttpClientOptions = {}
  ): Promise<Response> {
    const timeoutMs = overrideOpts.timeoutMs ?? baseOpts.timeoutMs ?? 15_000;
    const maxRetries = overrideOpts.maxRetries ?? baseOpts.maxRetries ?? 3;
    const baseDelayMs = overrideOpts.baseDelayMs ?? baseOpts.baseDelayMs ?? 1_000;
    const userAgent =
      overrideOpts.userAgent ?? baseOpts.userAgent ?? getDefaultUserAgent();
    const fetchImpl: FetchLike =
      overrideOpts.fetchImpl ??
      baseOpts.fetchImpl ??
      ((input, reqInit) => fetch(input, reqInit));
    const sleepImpl: SleepLike =
      overrideOpts.sleepImpl ?? baseOpts.sleepImpl ?? defaultSleep;
    const nowImpl: () => number =
      overrideOpts.nowImpl ?? baseOpts.nowImpl ?? (() => Date.now());

    const host = getHostname(url);
    const mergedHostMap = {
      ...DEFAULT_HOST_INTERVALS_MS,
      ...(baseOpts.hostIntervalsMs ?? {}),
      ...(overrideOpts.hostIntervalsMs ?? {}),
    };
    const minIntervalMs =
      overrideOpts.minHostIntervalMs ??
      baseOpts.minHostIntervalMs ??
      mergedHostMap[host] ??
      1_000;

    const totalAttempts = Math.max(1, maxRetries + 1);
    let lastError: unknown;
    let lastStatus: number | undefined;

    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      // Enforce per-host spacing before every attempt
      const lastTs = lastRequestByHost.get(host);
      const now = nowImpl();
      if (lastTs !== undefined && minIntervalMs > 0) {
        const elapsed = now - lastTs;
        if (elapsed < minIntervalMs) {
          await sleepImpl(minIntervalMs - elapsed);
        }
      }
      lastRequestByHost.set(host, nowImpl());

      const headers = mergeHeaders(init.headers, userAgent);
      const signal = init.signal ?? AbortSignal.timeout(timeoutMs);

      try {
        const res = await fetchImpl(url, {
          ...init,
          headers,
          signal,
        });

        if (res.ok) {
          return res;
        }

        lastStatus = res.status;
        if (!RETRYABLE_STATUSES.has(res.status) || attempt === totalAttempts - 1) {
          const bodyPreview = await res.text().catch(() => "");
          throw new HttpRequestError(
            `HTTP ${res.status} from ${host}${bodyPreview ? `: ${bodyPreview.slice(0, 180)}` : ""}`,
            url,
            attempt + 1,
            res.status
          );
        }

        const retryAfterMs = parseRetryAfterMs(
          res.headers.get("retry-after"),
          nowImpl()
        );
        const backoffMs =
          retryAfterMs !== null
            ? retryAfterMs
            : Math.min(30_000, baseDelayMs * Math.pow(2, attempt));
        await sleepImpl(backoffMs);
      } catch (err) {
        if (err instanceof HttpRequestError && err.status && !RETRYABLE_STATUSES.has(err.status)) {
          throw err;
        }
        lastError = err;
        if (attempt === totalAttempts - 1) {
          if (err instanceof HttpRequestError) {
            throw err;
          }
          throw new HttpRequestError(
            `Request to ${host} failed after ${attempt + 1} attempts: ${
              err instanceof Error ? err.message : String(err)
            }`,
            url,
            attempt + 1,
            lastStatus
          );
        }
        const backoffMs = Math.min(30_000, baseDelayMs * Math.pow(2, attempt));
        await sleepImpl(backoffMs);
      }
    }

    throw new HttpRequestError(
      `Request to ${host} failed: ${String(lastError)}`,
      url,
      totalAttempts,
      lastStatus
    );
  }

  async function fetchJson<T>(
    url: string,
    init: RequestInit = {},
    overrideOpts: HttpClientOptions = {}
  ): Promise<T> {
    const res = await request(url, init, overrideOpts);
    return (await res.json()) as T;
  }

  return { request, fetchJson };
}

const sharedHttpClient = createHttpClient();

export async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  opts?: HttpClientOptions
): Promise<Response> {
  if (opts?.fetchImpl || opts?.sleepImpl || opts?.nowImpl) {
    // Isolate test clients so mocked sleep/fetch never collide with global host tracking
    return createHttpClient(opts).request(url, init);
  }
  return sharedHttpClient.request(url, init, opts);
}

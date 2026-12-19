/**
 * Transport for the public srezAI API used by the Pi extension.
 *
 *   POST {baseURL}/api/v1/search  { query, num }
 *   POST {baseURL}/api/v1/read    { url, maxChars }
 */

export const DEFAULT_BASE_URL = "https://srezai.ru";
export const SEARCH_PATH = "/api/v1/search";
export const READ_PATH = "/api/v1/read";
export const USER_AGENT = "pi-srezai/0.1.0";

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 2;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 4_000;

export class SrezaiApiError extends Error {
  constructor(message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "SrezaiApiError";
    this.status = options.status;
    this.code = options.code;
    this.kind = options.kind ?? "http";
  }
}

export function apiUrl(baseURL, path) {
  const candidate = `${String(baseURL).replace(/\/+$/u, "")}${path}`;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new SrezaiApiError(`invalid srezAI base URL: ${baseURL}`, { kind: "network" });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SrezaiApiError("srezAI base URL must use http or https", { kind: "network" });
  }
  return url.toString();
}

function isAbortLike(error) {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("aborted"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function describeErrorBody(parsed, text, status, apiKey) {
  const detail =
    (typeof parsed?.detail_en === "string" && parsed.detail_en) ||
    (typeof parsed?.detail === "string" && parsed.detail) ||
    (typeof parsed?.message === "string" && parsed.message) ||
    (typeof parsed?.error === "string" && parsed.error) ||
    (typeof text === "string" && text.trim().slice(0, 500)) ||
    "empty response body";
  let safe = String(detail);
  if (apiKey) safe = safe.split(apiKey).join("[redacted]");
  return `srezAI API returned HTTP ${status}: ${safe}`;
}

export async function callSrezaiApi({
  baseURL = DEFAULT_BASE_URL,
  apiKey,
  path,
  body,
  signal,
  timeoutMs = 60_000,
  fetchImpl = globalThis.fetch,
  maxRetries = MAX_RETRIES,
  baseDelayMs = BASE_DELAY_MS,
  maxDelayMs = MAX_DELAY_MS,
}) {
  if (typeof apiKey !== "string" || apiKey.length === 0) {
    throw new SrezaiApiError("srezAI API key is missing", { kind: "http" });
  }
  if (typeof fetchImpl !== "function") {
    throw new SrezaiApiError("fetch is not available in this runtime", { kind: "network" });
  }

  const url = apiUrl(baseURL, path);
  const deadline = AbortSignal.timeout(Math.max(1, Math.trunc(timeoutMs)));
  const requestSignal = signal === undefined ? deadline : AbortSignal.any([signal, deadline]);

  const operationError = () => {
    if (signal?.aborted === true) {
      return new SrezaiApiError("srezAI request aborted by the caller", { kind: "aborted", cause: signal.reason });
    }
    if (deadline.aborted) {
      return new SrezaiApiError(`srezAI request timed out after ${timeoutMs} ms`, { kind: "timeout" });
    }
    return undefined;
  };

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let response;
    let text;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        body: JSON.stringify(body),
        signal: requestSignal,
      });
      text = await response.text();
    } catch (error) {
      const aborted = operationError();
      if (aborted) throw aborted;
      const wrapped = new SrezaiApiError(
        `srezAI request failed: ${error instanceof Error ? error.message : String(error)}`,
        { kind: "network", cause: error },
      );
      if (attempt >= maxRetries || isAbortLike(error)) throw wrapped;
      lastError = wrapped;
      try {
        await sleep(Math.min(maxDelayMs, baseDelayMs * 2 ** attempt), requestSignal);
        continue;
      } catch {
        const afterSleep = operationError();
        if (afterSleep) throw afterSleep;
        throw lastError;
      }
    }

    let parsed;
    let parseFailed = false;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : undefined;
    } catch {
      parseFailed = true;
    }

    if (!response.ok) {
      const error = new SrezaiApiError(describeErrorBody(parsed, text, response.status, apiKey), {
        status: response.status,
        code:
          (typeof parsed?.error_type === "string" && parsed.error_type) ||
          (typeof parsed?.code === "string" && parsed.code) ||
          undefined,
        kind: "http",
      });
      if (RETRYABLE_STATUSES.has(response.status) && attempt < maxRetries) {
        lastError = error;
        try {
          await sleep(Math.min(maxDelayMs, baseDelayMs * 2 ** attempt), requestSignal);
          continue;
        } catch {
          const afterSleep = operationError();
          if (afterSleep) throw afterSleep;
          throw error;
        }
      }
      throw error;
    }

    if (parseFailed || parsed === null || typeof parsed !== "object") {
      const error = new SrezaiApiError("srezAI API returned a non-JSON response", {
        kind: "parse",
        status: response.status,
      });
      if (attempt < maxRetries) {
        lastError = error;
        try {
          await sleep(Math.min(maxDelayMs, baseDelayMs * 2 ** attempt), requestSignal);
          continue;
        } catch {
          const afterSleep = operationError();
          if (afterSleep) throw afterSleep;
          throw error;
        }
      }
      throw error;
    }

    return parsed;
  }

  throw lastError ?? new SrezaiApiError("srezAI request failed", { kind: "network" });
}

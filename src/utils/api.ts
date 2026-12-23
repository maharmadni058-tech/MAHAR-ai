export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

interface ApiPostOptions {
  timeoutMs?: number;
  retries?: number;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

function parseJsonSafely(text: string): Record<string, unknown> | null {
  if (!text || !text.trim()) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function apiPostJson<T>(
  url: string,
  payload: unknown,
  options: ApiPostOptions = {}
): Promise<ApiResult<T>> {
  const timeoutMs = options.timeoutMs ?? 45000;
  const maxRetries = options.retries ?? 1;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') || '';
      const rawText = await response.text();
      const parsed = parseJsonSafely(rawText);

      if (response.ok) {
        if (parsed) {
          return { ok: true, status: response.status, data: parsed as T };
        }
        // Server returned 200 HTML (e.g. SPA fallback or auth screen)
        return {
          ok: false,
          status: response.status,
          error: 'Assistant backend returned an unexpected page instead of JSON. Please republish or refresh the site.',
        };
      }

      if (isRetryableStatus(response.status) && attempt < maxRetries) {
        await wait(650 * (attempt + 1));
        continue;
      }

      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        return {
          ok: false,
          status: response.status,
          error: parsed.error,
        };
      }

      if (response.status === 404 || response.status === 405) {
        return {
          ok: false,
          status: response.status,
          error: `Assistant API endpoint is unavailable (HTTP ${response.status}). Please re-publish the latest version so the backend server is active.`,
        };
      }

      if (response.status === 413) {
        return {
          ok: false,
          status: response.status,
          error: 'Audio recording was too large to upload. Try speaking a shorter command.',
        };
      }

      if (response.status >= 500) {
        return {
          ok: false,
          status: response.status,
          error: `Assistant server returned HTTP ${response.status}. Please try again in a moment.`,
        };
      }

      return {
        ok: false,
        status: response.status,
        error: contentType.includes('text/html')
          ? `Server returned an HTML error page (HTTP ${response.status}). Please refresh or republish the site.`
          : `Request failed (HTTP ${response.status}).`,
      };
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (!isAbort && attempt < maxRetries) {
        await wait(650 * (attempt + 1));
        continue;
      }

      if (isAbort) {
        return {
          ok: false,
          status: 0,
          error: 'Request timed out waiting for the assistant server. Please try again.',
        };
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          ok: false,
          status: 0,
          error: 'You appear to be offline. Check your internet connection and try again.',
        };
      }

      return {
        ok: false,
        status: 0,
        error: 'Could not reach the assistant server. Check your connection or try refreshing the published page.',
      };
    } finally {
      window.clearTimeout(timer);
    }
  }

  return {
    ok: false,
    status: 0,
    error: 'Could not reach the assistant server. Please try again.',
  };
}

import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from 'axios';

/** Statuses the API answers when a request can be retried as is (voconed: 503 for transient read failures). */
const RETRYABLE_STATUSES = [429, 503];
/** Only idempotent methods are retried: a repeated write could apply twice. */
const RETRYABLE_METHODS = ['get', 'head'];

export type HttpRetryOptions = {
  /** Retries after the first attempt. */
  retries: number;
  /** First backoff delay in ms when the response has no Retry-After; it doubles on each retry. */
  baseDelay: number;
  /** Upper bound in ms for any single wait, Retry-After included. */
  maxDelay: number;
};

export const HTTP_RETRY_DEFAULTS: HttpRetryOptions = { retries: 3, baseDelay: 250, maxDelay: 5000 };

type RetryableConfig = AxiosRequestConfig & { retryAttempt?: number };

const retryDelay = (error: AxiosError, attempt: number, opts: HttpRetryOptions): number => {
  const retryAfter = Number(error.response?.headers?.['retry-after']);
  if (Number.isFinite(retryAfter) && retryAfter >= 0) {
    return Math.min(retryAfter * 1000, opts.maxDelay);
  }
  // Full jitter, so clients that failed together don't retry together.
  return Math.random() * Math.min(opts.baseDelay * 2 ** attempt, opts.maxDelay);
};

/**
 * Creates the axios instance the API classes use. It retries idempotent requests answered with a
 * retryable status, so a transient 503 or 429 doesn't reach the caller as an error.
 */
export const createHttpClient = (
  options: Partial<HttpRetryOptions> = {},
  config: AxiosRequestConfig = {}
): AxiosInstance => {
  const opts = { ...HTTP_RETRY_DEFAULTS, ...options };
  const instance = axios.create(config);
  instance.interceptors.response.use(undefined, async (error: AxiosError) => {
    const req = error.config as RetryableConfig | undefined;
    const attempt = req?.retryAttempt ?? 0;
    if (
      !req ||
      attempt >= opts.retries ||
      !RETRYABLE_METHODS.includes((req.method ?? 'get').toLowerCase()) ||
      !RETRYABLE_STATUSES.includes(error.response?.status ?? 0)
    ) {
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, retryDelay(error, attempt, opts)));
    return instance.request({ ...req, retryAttempt: attempt + 1 } as RetryableConfig);
  });
  return instance;
};

/** Shared by the API classes; the global axios instance of the host app is left untouched. */
export const http = createHttpClient();

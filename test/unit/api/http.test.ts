import { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';
import { createHttpClient } from '../../../src/api/http';

type Reply = { status: number; headers?: Record<string, string> };

// Answers each request with the next reply, rejecting non-2xx as the real adapters do.
const scriptedAdapter = (replies: Reply[]) => {
  const calls: AxiosRequestConfig[] = [];
  const adapter = (config: AxiosRequestConfig): Promise<AxiosResponse> => {
    calls.push(config);
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
    const response = {
      data: { code: reply.status === 200 ? undefined : 5041 },
      status: reply.status,
      statusText: '',
      headers: reply.headers ?? {},
      config,
    } as AxiosResponse;
    if (reply.status >= 200 && reply.status < 300) return Promise.resolve(response);
    return Promise.reject(new AxiosError('failed', 'ERR_BAD_RESPONSE', config as any, null, response));
  };
  return { adapter, calls };
};

const fastRetries = { baseDelay: 1, maxDelay: 5 };

describe('HTTP client retries', () => {
  it('retries a GET answered with 503 until it succeeds', async () => {
    const { adapter, calls } = scriptedAdapter([{ status: 503 }, { status: 503 }, { status: 200 }]);
    const http = createHttpClient(fastRetries, { adapter });

    const res = await http.get('https://api.example/v2/elections/1');

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(3);
  });

  it('retries a GET answered with 429', async () => {
    const { adapter, calls } = scriptedAdapter([{ status: 429, headers: { 'retry-after': '0' } }, { status: 200 }]);
    const http = createHttpClient(fastRetries, { adapter });

    await expect(http.get('https://api.example/v2/chain/info')).resolves.toMatchObject({ status: 200 });
    expect(calls).toHaveLength(2);
  });

  it('gives up after the configured retries and surfaces the last error', async () => {
    const { adapter, calls } = scriptedAdapter([{ status: 503 }]);
    const http = createHttpClient({ ...fastRetries, retries: 2 }, { adapter });

    await expect(http.get('https://api.example/v2/elections/1')).rejects.toMatchObject({ response: { status: 503 } });
    expect(calls).toHaveLength(3);
  });

  it('does not retry a POST', async () => {
    const { adapter, calls } = scriptedAdapter([{ status: 503 }, { status: 200 }]);
    const http = createHttpClient(fastRetries, { adapter });

    await expect(http.post('https://api.example/v2/chain/transactions', {})).rejects.toMatchObject({
      response: { status: 503 },
    });
    expect(calls).toHaveLength(1);
  });

  it('does not retry statuses that are not retryable', async () => {
    const { adapter, calls } = scriptedAdapter([{ status: 500 }, { status: 200 }]);
    const http = createHttpClient(fastRetries, { adapter });

    await expect(http.get('https://api.example/v2/elections/1')).rejects.toMatchObject({ response: { status: 500 } });
    expect(calls).toHaveLength(1);
  });
});

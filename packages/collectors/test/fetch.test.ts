import { describe, expect, test } from 'bun:test';
import { fetcherWithNetwork, createSecureFetcher } from '../src/fetch.ts';
import {
  isPublicAddress,
  publicURL,
  requestPinned,
  resolvePublicAddress,
  type Address,
  type WireRequest,
  type WireResponse,
} from '../src/network.ts';
import { requestBudget } from '../src/common.ts';
import type { FetchResult } from '../src/types.ts';

const limits = { maxRequests: 10, maxResponseBytes: 1024, timeoutMs: 1000, reserve: () => true };
const publicAddresses = async () => [{ address: '93.184.216.34', family: 4 }];
const response: WireResponse = {
  status: 200,
  headers: { 'content-type': 'text/plain; charset=utf-8' },
  bytes: Buffer.from('Public evidence 😀'),
  truncated: false,
};

describe('public-address policy', () => {
  for (const address of [
    '0.0.0.0',
    '10.1.2.3',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.1',
    '100.64.0.1',
    '100.127.255.254',
    '198.18.0.1',
    '192.0.2.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    '64:ff9b::a00:1',
    '2002:7f00:1::',
    '2001::1',
    '2001:db8::1',
    '3fff::1',
  ])
    test(`rejects ${address}`, () => expect(isPublicAddress(address)).toBe(false));
  for (const address of [
    '8.8.8.8',
    '93.184.216.34',
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
  ])
    test(`admits public unicast ${address}`, () => expect(isPublicAddress(address)).toBe(true));
  test('URL normalization cannot conceal forbidden addresses or credentials', () => {
    for (const url of [
      'http://2130706433/',
      'http://0x7f000001/',
      'http://0177.0.0.1/',
      'http://[::ffff:127.0.0.1]/',
      'http://user:secret@example.com/',
      'http://localhost./',
      'http://service.internal/',
      'file:///etc/passwd',
      'http://example.com:22/',
      'https://example.com:80/',
      'http://example.com/\nignored',
    ])
      expect(() => publicURL(url)).toThrow();
    expect(publicURL('https://example.com/path#fragment').href).toBe('https://example.com/path');
  });
  test('all DNS answers are checked, not merely the first chosen IP', async () => {
    await expect(
      resolvePublicAddress(
        publicURL('https://example.com/'),
        new AbortController().signal,
        async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '127.0.0.1', family: 4 },
        ],
      ),
    ).rejects.toThrow('non_public_dns_answer');
  });
});

describe('bounded fetch behavior', () => {
  test('a private search-result URL never reaches DNS, reservations or sockets', async () => {
    let lookups = 0,
      requests = 0,
      reservations = 0;
    const fetcher = fetcherWithNetwork(
      {
        ...limits,
        reserve: () => {
          reservations++;
          return true;
        },
      },
      async () => {
        lookups++;
        return publicAddresses();
      },
      async () => {
        requests++;
        return response;
      },
    );
    const result = await fetcher.fetch({ url: 'http://169.254.169.254/latest/meta-data/' });
    expect(result.status).toBe('denied');
    expect(result.usage.provider_requests).toBe(0);
    expect([lookups, requests, reservations]).toEqual([0, 0, 0]);
    expect(result.artifacts[0].receipt.confidentiality).toBe('private');
  });
  test('each redirect resolves again, and rebinding cannot alter the connected address', async () => {
    let resolutions = 0;
    const requests: WireRequest[] = [];
    const fetcher = fetcherWithNetwork(
      limits,
      async () => {
        resolutions++;
        return resolutions === 1 ? publicAddresses() : [{ address: '127.0.0.1', family: 4 }];
      },
      async (request) => {
        requests.push(request);
        return {
          status: 302,
          headers: { location: '/rebound' },
          bytes: new Uint8Array(),
          truncated: false,
        };
      },
    );
    const result = await fetcher.fetch({ url: 'https://example.com/start' });
    expect(result.status).toBe('denied');
    expect(resolutions).toBe(2);
    expect(requests.length).toBe(1);
    expect(requests[0].address).toEqual({ address: '93.184.216.34', family: 4 });
    expect(result.hops.length).toBe(1);
    expect(result.usage.provider_requests).toBe(1);
  });
  test('cross-origin redirects to private literals fail before a second dispatch', async () => {
    let requests = 0;
    const fetcher = fetcherWithNetwork(limits, publicAddresses, async () => {
      requests++;
      return {
        status: 302,
        headers: { location: 'http://[::1]/admin' },
        bytes: new Uint8Array(),
        truncated: false,
      };
    });
    expect((await fetcher.fetch({ url: 'https://example.com/' })).status).toBe('denied');
    expect(requests).toBe(1);
  });
  test('public redirects retain original/final identities and consume each request', async () => {
    const seen: WireRequest[] = [];
    const fetcher = fetcherWithNetwork(limits, publicAddresses, async (request) => {
      seen.push(request);
      return seen.length === 1
        ? {
            status: 301,
            headers: { location: 'https://example.org/final' },
            bytes: new Uint8Array(),
            truncated: false,
          }
        : response;
    });
    const result = await fetcher.fetch({ url: 'https://example.com/start' });
    expect(result.status).toBe('ok');
    expect(result.original_url).toBe('https://example.com/start');
    expect(result.final_url).toBe('https://example.org/final');
    expect(result.hops.length).toBe(2);
    expect(result.usage.provider_requests).toBe(2);
    expect(result.text).toBe('Public evidence 😀');
    expect(result.content_sha256).toHaveLength(64);
    expect(
      seen.every(
        (request) => !('cookie' in request.headers) && !('authorization' in request.headers),
      ),
    ).toBe(true);
  });
  test('denial, unsupported encoding, invalid UTF8 and truncation remain distinct', async () => {
    const cases: [WireResponse, FetchResult['status']][] = [
      [{ ...response, status: 403 }, 'denied'],
      [
        { ...response, headers: { 'content-type': 'application/octet-stream' } },
        'unsupported_content',
      ],
      [
        { ...response, headers: { 'content-type': 'text/plain', 'content-encoding': 'gzip' } },
        'unsupported_content',
      ],
      [
        { ...response, headers: { 'content-type': 'text/plain; charset=iso-8859-1' } },
        'unsupported_content',
      ],
      [{ ...response, bytes: new Uint8Array([0xff, 0xff]) }, 'capture_error'],
      [
        { ...response, truncated: true, bytes: Buffer.from('Evidence 😀').subarray(0, 11) },
        'truncated',
      ],
    ];
    for (const [wire, status] of cases) {
      const result = await fetcherWithNetwork(limits, publicAddresses, async () => wire).fetch({
        url: 'https://example.com/',
      });
      expect(result.status).toBe(status);
      expect(result.artifacts.length).toBeGreaterThanOrEqual(2);
    }
  });
  test('redirect loops and chain caps fail visibly', async () => {
    let count = 0;
    const fetcher = fetcherWithNetwork(
      { ...limits, maxRedirects: 1 },
      publicAddresses,
      async () => {
        count++;
        return {
          status: 302,
          headers: { location: `/hop-${count}` },
          bytes: new Uint8Array(),
          truncated: false,
        };
      },
    );
    const result = await fetcher.fetch({ url: 'https://example.com/' });
    expect(result.error).toBe('redirect_limit');
    expect(count).toBe(2);
  });
  test('concurrent requests cannot overspend a one-request reservation', async () => {
    let calls = 0,
      reservations = 0;
    const fetcher = fetcherWithNetwork(
      {
        ...limits,
        maxRequests: 1,
        reserve: () => {
          reservations++;
          return true;
        },
      },
      publicAddresses,
      async () => {
        calls++;
        return response;
      },
    );
    const results = await Promise.all([
      fetcher.fetch({ url: 'https://example.com/a' }),
      fetcher.fetch({ url: 'https://example.com/b' }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['budget_exhausted', 'ok']);
    expect([calls, reservations]).toEqual([1, 1]);
  });
  test('DNS stalls and already canceled requests do not hang or dispatch', async () => {
    const deferred = Promise.withResolvers<Address[]>();
    let requests = 0;
    const fetcher = fetcherWithNetwork(
      { ...limits, timeoutMs: 10 },
      () => deferred.promise,
      async () => {
        requests++;
        return response;
      },
    );
    expect((await fetcher.fetch({ url: 'https://example.com/' })).status).toBe('canceled');
    deferred.resolve([{ address: '93.184.216.34', family: 4 }]);
    expect(requests).toBe(0);
    const controller = new AbortController();
    controller.abort();
    expect(
      (await createSecureFetcher(limits).fetch({ url: 'https://example.com/' }, controller.signal))
        .status,
    ).toBe('canceled');
  });
  test('frozen request ceilings cannot be widened by mutating caller options', async () => {
    const options = { ...limits, maxRequests: 1 };
    const reserve = requestBudget(options);
    options.maxRequests = 20;
    const signal = new AbortController().signal;
    await reserve('search', signal);
    await expect(reserve('search', signal)).rejects.toThrow('request_budget_exhausted');
  });
});

describe('socket transport with explicit loopback fixture policy', () => {
  test('connects to pinned IP, never resolves original hostname, and bounds body bytes', async () => {
    let calls = 0,
      host = '';
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request) {
        calls++;
        host = request.headers.get('host') ?? '';
        return new Response('A'.repeat(4096), {
          headers: { 'content-type': 'text/plain', 'set-cookie': 'not evidence' },
        });
      },
    });
    try {
      // Only this transport fixture bypasses publicURL. Production createSecureFetcher cannot select a private address/port.
      const url = new URL(`http://never-resolve.invalid:${server.port}/evidence`);
      const reply = await requestPinned({
        url,
        address: { address: '127.0.0.1', family: 4 },
        method: 'GET',
        headers: {},
        maxBytes: 8,
        signal: AbortSignal.timeout(1000),
      });
      expect(calls).toBe(1);
      expect(host).toBe(url.host);
      expect(reply.bytes.byteLength).toBe(8);
      expect(reply.truncated).toBe(true);
      expect(reply.headers['set-cookie']).toBeUndefined();
      expect(() => publicURL(url.href)).toThrow();
    } finally {
      await server.stop(true);
    }
  });
});

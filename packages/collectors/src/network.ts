import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { abortable, CaptureFailure, integer } from './common.ts';

export interface Address {
  address: string;
  family: number;
}
export type Resolver = (host: string) => Promise<Address[]>;
export const systemResolver: Resolver = (host) => lookup(host, { all: true, verbatim: true });

/** Conservative public-unicast allowlist: reject transition/special-use ranges, not just RFC1918. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (version !== 6 || address.includes('%') || address.includes('.')) return false;
  const halves = address.toLowerCase().split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  const parts =
    halves.length === 1
      ? left
      : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  const words = parts.map((part) => parseInt(part, 16));
  if (words.length !== 8 || (words[0] & 0xe000) !== 0x2000) return false; // Only 2000::/3.
  if (words[0] === 0x2002 || (words[0] === 0x2001 && (words[1] < 0x0200 || words[1] === 0x0db8)))
    return false;
  if (words[0] === 0x3fff && words[1] < 0x1000) return false; // Documentation 3fff::/20.
  return true;
}
export function publicURL(input: string): URL {
  if (input.length > 8192 || /[\u0000-\u0020\u007f]/u.test(input))
    throw new CaptureFailure('unsafe_url');
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new CaptureFailure('unsafe_url');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.port !== '' && url.port !== (url.protocol === 'https:' ? '443' : '80'))
  )
    throw new CaptureFailure('unsafe_url');
  const host = url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    /\.(?:localhost|local|internal|home|lan|test|invalid)$/.test(host) ||
    (!host.includes('.') && !isIP(host))
  )
    throw new CaptureFailure('unsafe_host');
  if (isIP(host) && !isPublicAddress(host)) throw new CaptureFailure('non_public_address');
  url.hash = '';
  return url;
}
export async function resolvePublicAddress(
  url: URL,
  signal: AbortSignal,
  resolve: Resolver = systemResolver,
): Promise<Address> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  const addresses = family ? [{ address: host, family }] : await abortable(resolve(host), signal);
  if (
    !addresses.length ||
    addresses.length > 64 ||
    addresses.some((item) => !isPublicAddress(item.address) || isIP(item.address) !== item.family)
  )
    throw new CaptureFailure('non_public_dns_answer');
  if (signal.aborted) throw new CaptureFailure('canceled');
  return addresses[0]; // Pin this exact answer; never resolve again at connection time.
}
export interface WireRequest {
  url: URL;
  address: Address;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: Uint8Array;
  maxBytes: number;
  signal: AbortSignal;
}
export interface WireResponse {
  status: number;
  headers: Record<string, string>;
  bytes: Uint8Array;
  truncated: boolean;
}
export type Transport = (request: WireRequest) => Promise<WireResponse>;
/** No redirects, proxies, cookies, decompression, automatic retries or pooled DNS reuse. */
export const requestPinned: Transport = async (input) => {
  integer(input.maxBytes, 1, 16_777_216);
  if (input.signal.aborted) throw new CaptureFailure('canceled');
  const result = Promise.withResolvers<WireResponse>();
  const chunks: Buffer[] = [];
  let total = 0;
  let settled = false;
  const hostname = input.url.hostname.replace(/^\[|\]$/g, '');
  const request = (input.url.protocol === 'https:' ? httpsRequest : httpRequest)(
    {
      protocol: input.url.protocol,
      hostname: input.address.address,
      family: input.address.family,
      port: input.url.port ? Number(input.url.port) : input.url.protocol === 'https:' ? 443 : 80,
      method: input.method,
      path: input.url.pathname + input.url.search,
      headers: {
        ...input.headers,
        host: input.url.host,
        'accept-encoding': 'identity',
        connection: 'close',
      },
      agent: false,
      signal: input.signal,
      maxHeaderSize: 16_384,
      ...(input.url.protocol === 'https:'
        ? {
            servername: isIP(hostname) ? undefined : hostname,
            rejectUnauthorized: true,
            checkServerIdentity: (
              _host: string,
              certificate: Parameters<typeof checkServerIdentity>[1],
            ) => checkServerIdentity(hostname, certificate),
          }
        : {}),
    },
    (response) => {
      const headers: Record<string, string> = {};
      // Exclude Set-Cookie and any arbitrary reflected authorization headers from persisted evidence.
      for (const name of [
        'content-type',
        'content-encoding',
        'content-length',
        'location',
        'api-revision',
        'api-version',
        'retry-after',
      ]) {
        const value = response.headers[name];
        if (typeof value === 'string') headers[name] = value;
      }
      const finish = (truncated: boolean) => {
        if (settled) return;
        settled = true;
        result.resolve({
          status: response.statusCode ?? 0,
          headers,
          bytes: Buffer.concat(chunks, total),
          truncated,
        });
      };
      response.on('data', (chunk: Buffer) => {
        const remaining = input.maxBytes - total;
        if (chunk.length > remaining) {
          if (remaining > 0) {
            chunks.push(chunk.subarray(0, remaining));
            total += remaining;
          }
          finish(true);
          response.destroy();
          request.destroy();
        } else {
          chunks.push(chunk);
          total += chunk.length;
        }
      });
      response.on('end', () => finish(false));
      response.on('error', () => {
        if (!settled) {
          settled = true;
          result.reject(new CaptureFailure('response_transport_error'));
        }
      });
      response.on('aborted', () => {
        if (!settled) {
          settled = true;
          result.reject(new CaptureFailure('response_transport_error'));
        }
      });
    },
  );
  request.on('error', () => {
    if (!settled) {
      settled = true;
      result.reject(
        new CaptureFailure(input.signal.aborted ? 'canceled' : 'request_transport_error'),
      );
    }
  });
  request.end(input.body);
  return result.promise;
};

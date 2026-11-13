import { describe, expect, test } from 'bun:test';
import { captureSource, evidenceSpan, normalizeURL, resolveCitation, sourceText } from './index.ts';
import { source, time } from '../grading/test-fixtures.ts';

describe('captured evidence', () => {
  test('preserves query distinctions and evidence fragments while removing tracking', () => {
    expect(normalizeURL('https://EXAMPLE.com/a?locale=fr&utm_source=x#proof')).toBe(
      'https://example.com/a?locale=fr#proof',
    );
    expect(normalizeURL('https://example.com/a?locale=en#proof')).not.toBe(
      normalizeURL('https://example.com/a?locale=fr#proof'),
    );
    expect(() => normalizeURL('https://user:secret@example.com/a')).toThrow();
  });
  test('converts explicit offset units without splitting unicode characters', () => {
    const answer = 'A😀éZ';
    expect(evidenceSpan(answer, 1, 3, 'unicode_codepoint').text).toBe('😀é');
    expect(evidenceSpan(answer, 1, 4, 'utf16_codeunit').text).toBe('😀é');
    expect(evidenceSpan(answer, 1, 7, 'utf8_byte').text).toBe('😀é');
    expect(() => evidenceSpan(answer, 1, 2, 'utf16_codeunit')).toThrow();
    expect(() => evidenceSpan(answer, 1, 3, 'utf8_byte')).toThrow();
    expect(() => evidenceSpan(answer, 0, 10, 'unicode_codepoint')).toThrow();
  });
  test('retains original URL and explicit redirects, rejects fabricated mappings', () => {
    const captured = source();
    const redirected = captureSource({
      receipt: captured.receipt,
      bytes: captured.bytes,
      final_url: 'https://maple.example/new',
      redirect_urls: ['https://maple.example/redirect'],
      provider_citation_ids: ['provider-7'],
    });
    const citation = {
      source_id: 'source',
      url: 'https://maple.example/new',
      span_start: 0,
      span_end: 5,
      offset_unit: 'unicode_codepoint' as const,
    };
    expect(
      resolveCitation('Maple', citation, [redirected], time).source.provider_citation_ids,
    ).toEqual(['provider-7']);
    expect(redirected.receipt.original_url).toBe('https://maple.example/docs');
    expect(() =>
      resolveCitation('Maple', { ...citation, url: 'https://evil.example' }, [redirected], time),
    ).toThrow();
    expect(() =>
      resolveCitation('Maple', { ...citation, source_id: 'fabricated' }, [redirected], time),
    ).toThrow();
  });
  test('denied evidence is unavailable, changed bytes fail integrity, expiry is explicit', () => {
    const denied = source('', {
      capture_status: 'denied',
      snapshot_path: null,
      snapshot_sha256: null,
    });
    expect(sourceText(denied)).toBeNull();
    const captured = source();
    captured.bytes![0] = 88;
    expect(() => sourceText(captured)).toThrow('changed');
    const expired = { ...source(), valid_until: time };
    expect(
      resolveCitation(
        'Maple',
        {
          source_id: 'source',
          url: 'https://maple.example/docs',
          span_start: 0,
          span_end: 5,
          offset_unit: 'unicode_codepoint',
        },
        [expired],
        time,
      ).current,
    ).toBe(false);
  });
});

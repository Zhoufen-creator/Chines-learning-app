import { describe, expect, it } from 'vitest';
import {
  assertLoopback,
  formatEnvFile,
  isLoopbackUrl,
  parseStatus,
} from './e2e-env';

const STATUS = [
  'API_URL="http://127.0.0.1:54321"',
  'ANON_KEY="legacy-anon"',
  'PUBLISHABLE_KEY="sb_publishable_local"',
  'SECRET_KEY="sb_secret_do_not_use"',
  'SERVICE_ROLE_KEY="service-role-do-not-use"',
  'JWT_SECRET="jwt-do-not-use"',
].join('\n');

describe('parseStatus', () => {
  it('takes the API URL and the publishable key and nothing else', () => {
    expect(parseStatus(STATUS)).toEqual({
      url: 'http://127.0.0.1:54321',
      publishableKey: 'sb_publishable_local',
    });
  });

  it('falls back to the anon key when there is no publishable key', () => {
    const output = 'API_URL="http://localhost:54321"\nANON_KEY="anon"\n';
    expect(parseStatus(output)).toEqual({
      url: 'http://localhost:54321',
      publishableKey: 'anon',
    });
  });

  it('returns null when a value is missing', () => {
    expect(parseStatus('')).toBeNull();
    expect(parseStatus('API_URL="http://127.0.0.1:54321"')).toBeNull();
  });

  it('refuses a URL that is not on this machine', () => {
    const output = 'API_URL="https://abc.supabase.co"\nPUBLISHABLE_KEY="k"';
    expect(() => parseStatus(output)).toThrow(/loopback/);
  });
});

describe('formatEnvFile', () => {
  it('writes exactly the two VITE variables', () => {
    const text = formatEnvFile({
      url: 'http://127.0.0.1:54321',
      publishableKey: 'sb_publishable_local',
    });
    expect(text).toBe(
      'VITE_SUPABASE_URL=http://127.0.0.1:54321\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local\n',
    );
    expect(text).not.toMatch(/secret|service/i);
  });

  it('writes both empty when Supabase is not running', () => {
    expect(formatEnvFile(null)).toBe(
      'VITE_SUPABASE_URL=\nVITE_SUPABASE_PUBLISHABLE_KEY=\n',
    );
  });
});

describe('loopback check', () => {
  it('accepts local hosts and rejects the rest', () => {
    expect(isLoopbackUrl('http://localhost:54321')).toBe(true);
    expect(isLoopbackUrl('http://127.0.0.1:54321')).toBe(true);
    expect(isLoopbackUrl('http://[::1]:54321')).toBe(true);
    expect(isLoopbackUrl('https://abc.supabase.co')).toBe(false);
    expect(isLoopbackUrl('http://127.0.0.1.evil.com')).toBe(false);
    expect(isLoopbackUrl('not a url')).toBe(false);
  });

  it('lets an empty value through', () => {
    expect(() => assertLoopback('', 'x')).not.toThrow();
    expect(() => assertLoopback('https://abc.supabase.co', 'x')).toThrow();
  });
});

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Redacts API keys, OAuth tokens, query tokens, and Bearer secrets from error strings before logging or returning to clients.
 */
export function sanitizeServerErrorText(msg?: string): string {
  if (!msg || typeof msg !== 'string') return '';
  return msg
    .replace(/([?&](?:key|api_key|access_token)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\bAIzaSy[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_KEY]')
    .replace(/\bAQ\.[A-Za-z0-9._-]{10,}\b/g, '[REDACTED_KEY]')
    .replace(/\bya29\.[A-Za-z0-9._-]{10,}\b/g, '[REDACTED_TOKEN]');
}

/**
 * Checks strict hostname equality or subdomain suffix matching (e.g. "www.youtube.com" matches "youtube.com",
 * whereas "youtube.com.attacker.test" does NOT).
 */
export function hasDomainSuffix(hostname: string, domain: string): boolean {
  const host = (hostname || '').trim().toLowerCase().replace(/\.+$/, '');
  const base = (domain || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!host || !base) return false;
  return host === base || host.endsWith(`.${base}`);
}

/**
 * Reads an HTTP response body as UTF-8 text while capping total bytes downloaded
 * so oversized/malicious upstream payloads cannot exhaust server memory.
 */
export async function readBoundedResponseText(
  response: globalThis.Response,
  maxBytes = 1_500_000
): Promise<string> {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const fallback = await response.text();
    return fallback.slice(0, maxBytes);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = maxBytes - totalBytes;
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        break;
      }

      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        await reader.cancel().catch(() => {});
        break;
      }

      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Checks whether a request Origin header is an explicitly trusted web, LAN, tunnel, or Capacitor native origin.
 */
export function isAllowedCorsOrigin(origin: string, appUrl?: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:') return true;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.run.app') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.aistudio.google.com') ||
      host.endsWith('.ai.studio') ||
      host.endsWith('.trycloudflare.com') ||
      host.endsWith('.cfargotunnel.com')
    ) {
      return true;
    }
    const configuredAppUrl = (appUrl ?? process.env.APP_URL ?? '').trim();
    if (configuredAppUrl) {
      const appHost = new URL(configuredAppUrl).hostname.toLowerCase();
      if (host === appHost) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function evaluateCorsRequest(originHeader: unknown, appUrl?: string): {
  hasOrigin: boolean;
  allowedOrigin: string | null;
  rejectedOrigin: boolean;
} {
  const origin = typeof originHeader === 'string' ? originHeader.trim() : '';
  if (!origin) {
    return { hasOrigin: false, allowedOrigin: null, rejectedOrigin: false };
  }
  if (isAllowedCorsOrigin(origin, appUrl)) {
    return { hasOrigin: true, allowedOrigin: origin, rejectedOrigin: false };
  }
  return { hasOrigin: true, allowedOrigin: null, rejectedOrigin: true };
}


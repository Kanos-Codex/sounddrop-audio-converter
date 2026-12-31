import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

export class UrlValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'UrlValidationError';
    this.status = status;
  }
}

/**
 * Known streaming web pages that do not expose direct downloadable media streams.
 */
const STREAMING_PAGE_HOSTS = new Map<string, string>([
  ['youtube.com', 'YouTube'],
  ['youtu.be', 'YouTube'],
  ['music.youtube.com', 'YouTube Music'],
  ['open.spotify.com', 'Spotify'],
  ['spotify.com', 'Spotify'],
  ['music.apple.com', 'Apple Music'],
  ['soundcloud.com', 'SoundCloud'],
  ['tidal.com', 'Tidal'],
  ['deezer.com', 'Deezer'],
]);

export function checkStreamingPlatformHost(hostname: string): string | null {
  const lower = hostname.toLowerCase().replace(/^www\./, '');
  for (const [domain, label] of STREAMING_PAGE_HOSTS.entries()) {
    if (lower === domain || lower.endsWith(`.${domain}`)) {
      return label;
    }
  }
  return null;
}

export function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // fc00::/7 ULA
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // fe80::/10 link-local
  }
  if (normalized.startsWith('ff')) return true; // multicast

  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  if (normalized.startsWith('::ffff:')) {
    const v4Part = normalized.slice(7);
    if (net.isIPv4(v4Part)) {
      return isPrivateOrReservedIPv4(v4Part);
    }
    // Hex form ::ffff:7f00:1
    const hexMatch = v4Part.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = Number.parseInt(hexMatch[1], 16);
      const lo = Number.parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIPv4(dotted);
    }
    return true;
  }

  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIPv4(ip);
  if (version === 6) return isPrivateOrReservedIPv6(ip);
  return true;
}

export function parseAndValidateUrlSyntax(rawUrl: string): URL {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new UrlValidationError('Please paste an online audio or media link.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new UrlValidationError('That link is not a valid URL. Make sure it starts with https:// or http://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UrlValidationError('Only http:// and https:// links are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new UrlValidationError('Links containing embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new UrlValidationError('Local or internal network addresses cannot be fetched.');
  }

  const platform = checkStreamingPlatformHost(host);
  if (platform) {
    throw new UrlValidationError(
      `${platform} web pages do not expose direct audio files. Paste a direct media link (.mp3, .wav, .flac, .m4a, .ogg, .mp4), upload a local file, or try one of the studio reference links.`,
      422,
    );
  }

  if (net.isIP(host) && isBlockedIp(host)) {
    throw new UrlValidationError('Private or loopback IP addresses are blocked for security.');
  }

  return parsed;
}

/**
 * Full async validation including DNS resolution to prevent DNS rebinding / private IP targeting.
 */
export async function validateRemoteMediaUrl(rawUrl: string): Promise<URL> {
  const parsed = parseAndValidateUrlSyntax(rawUrl);

  // Skip DNS lookup if hostname is already a valid public IP literal
  if (net.isIP(parsed.hostname)) {
    if (isBlockedIp(parsed.hostname)) {
      throw new UrlValidationError('Private or loopback IP addresses are blocked for security.');
    }
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(parsed.hostname, { all: true, verbatim: true });
  } catch {
    throw new UrlValidationError(`Could not resolve hostname "${parsed.hostname}". Check the link and try again.`);
  }

  if (!records || records.length === 0) {
    throw new UrlValidationError(`Could not resolve hostname "${parsed.hostname}".`);
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new UrlValidationError('That host resolves to a restricted network address and cannot be fetched.');
    }
  }

  return parsed;
}

/**
 * Resolve a path strictly inside `baseDir` (trailing path.sep guard).
 */
export function resolveConfinedPath(baseDir: string, filename: string): string {
  const safeName = path.basename(filename);
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, safeName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid file path.');
  }
  return resolvedTarget;
}

/**
 * Build a safe Content-Disposition attachment filename.
 */
export function sanitizeDownloadFilename(rawName: string, extension: string): string {
  const ext = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp3';
  const base = rawName
    .replace(/\.[^.]{1,8}$/, '')
    .replace(/["'\\\r\n/:\x00-\x1f]/g, '')
    .replace(/[^a-zA-Z0-9\s\-_().]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${base || 'sounddrop-audio'}.${ext}`;
}

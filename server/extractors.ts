export type MediaAvailability = 'full' | 'preview' | 'metadata_only';

export interface ExtractedMediaCandidate {
  url: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  durationLabel?: string;
  availability?: MediaAvailability;
  sourceNote: string;
  priority: number;
}

export interface PageExtractionResult {
  pageTitle: string | null;
  artist: string | null;
  album: string | null;
  artworkUrl: string | null;
  candidates: ExtractedMediaCandidate[];
}

export interface InspectUrlResult {
  status: 'direct' | 'preview' | 'multi' | 'metadata_only';
  url: string;
  title: string;
  artist: string | null;
  album: string | null;
  platform: string | null;
  artworkUrl: string | null;
  sourceNote: string | null;
  message: string | null;
  candidates: ExtractedMediaCandidate[];
}

const DIRECT_MEDIA_EXT_RE = /\.(mp3|wav|flac|m4a|aac|ogg|opus|aiff|aif|mp4|webm|mov|mkv)(?:[?#]|$)/i;
const MAX_FEED_ITEMS = 25;

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .trim();
}

export function sanitizeArtworkUrl(raw: unknown, baseUrl?: string): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = decodeHtmlEntities(raw);
  if (!cleaned) return null;
  try {
    const resolved = baseUrl ? new URL(cleaned, baseUrl) : new URL(cleaned);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function scoreMediaUrl(url: string, mimeHint = ''): number {
  const lowerUrl = url.toLowerCase();
  const lowerMime = mimeHint.toLowerCase();
  if (lowerUrl.includes('.flac') || lowerMime.includes('flac')) return 100;
  if (lowerUrl.includes('.wav') || lowerMime.includes('wav')) return 95;
  if (lowerUrl.includes('.m4a') || lowerUrl.includes('.aac') || lowerMime.includes('audio/mp4') || lowerMime.includes('audio/aac')) return 90;
  if (lowerUrl.includes('.mp3') || lowerMime.includes('audio/mpeg')) return 88;
  if (lowerUrl.includes('.ogg') || lowerUrl.includes('.opus') || lowerMime.includes('audio/ogg') || lowerMime.includes('audio/opus')) return 84;
  if (lowerMime.startsWith('audio/')) return 80;
  if (lowerUrl.includes('.mp4') || lowerUrl.includes('.webm') || lowerUrl.includes('.mov') || lowerMime.startsWith('video/')) return 60;
  return 40;
}

function safeResolveHttpUrl(candidate: string, baseUrl: string): string | null {
  try {
    const cleaned = decodeHtmlEntities(candidate);
    if (!cleaned || cleaned.startsWith('javascript:') || cleaned.startsWith('data:') || cleaned.startsWith('blob:')) {
      return null;
    }
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function extractMetaContent(html: string, attrName: string, attrValue: string): string | null {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern1 = new RegExp(`<meta[^>]*${attrName}=["']${escaped}["'][^>]*content=["']([^"']+)["'][^>]*>`, 'i');
  const pattern2 = new RegExp(`<meta[^>]*content=["']([^"']+)["'][^>]*${attrName}=["']${escaped}["'][^>]*>`, 'i');
  const match = html.match(pattern1) ?? html.match(pattern2);
  return match?.[1] ? decodeHtmlEntities(match[1]) : null;
}

function extractTagText(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const match = xml.match(re);
  if (!match?.[1]) return null;
  const cleaned = match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
  return cleaned ? decodeHtmlEntities(cleaned) : null;
}

function formatSecondsLabel(seconds: number | undefined | null): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return undefined;
  const rounded = Math.round(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function extractJsonLdMedia(html: string, baseUrl: string, fallbackArtwork: string | null): ExtractedMediaCandidate[] {
  const results: ExtractedMediaCandidate[] = [];
  const scriptRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRe.exec(html)) !== null) {
    try {
      const json = JSON.parse(scriptMatch[1].trim());
      const visit = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          for (const item of node) visit(item);
          return;
        }
        const rec = node as Record<string, unknown>;
        const nodeImage =
          typeof rec.image === 'string'
            ? sanitizeArtworkUrl(rec.image, baseUrl)
            : typeof rec.thumbnailUrl === 'string'
              ? sanitizeArtworkUrl(rec.thumbnailUrl, baseUrl)
              : fallbackArtwork;
        const artistObj = rec.byArtist as { name?: string } | undefined;
        const artistName = typeof artistObj?.name === 'string' ? decodeHtmlEntities(artistObj.name) : undefined;

        if (typeof rec.contentUrl === 'string') {
          const resolved = safeResolveHttpUrl(rec.contentUrl, baseUrl);
          if (resolved && DIRECT_MEDIA_EXT_RE.test(resolved)) {
            results.push({
              url: resolved,
              title: typeof rec.name === 'string' ? decodeHtmlEntities(rec.name) : undefined,
              artist: artistName,
              artworkUrl: nodeImage ?? undefined,
              availability: 'full',
              sourceNote: 'Extracted from page structured data',
              priority: scoreMediaUrl(resolved, typeof rec.encodingFormat === 'string' ? rec.encodingFormat : ''),
            });
          }
        }
        if (rec.audio) visit(rec.audio);
        if (rec.track) visit(rec.track);
        if (rec.associatedMedia) visit(rec.associatedMedia);
        if (rec['@graph']) visit(rec['@graph']);
      };
      visit(json);
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }
  return results;
}

/**
 * Safely parse Bandcamp-style embedded track JSON from `data-tralbum="..."` attributes
 * without executing any remote scripts.
 */
export function extractBandcampStyleTracks(
  html: string,
  baseUrl: string,
  fallbackArtwork: string | null,
): ExtractedMediaCandidate[] {
  const results: ExtractedMediaCandidate[] = [];
  const attrMatch = html.match(/data-tralbum=(["'])(\{[\s\S]*?\})\1/i);
  if (!attrMatch?.[2]) return results;

  try {
    const rawJson = decodeHtmlEntities(attrMatch[2]);
    const parsed = JSON.parse(rawJson) as {
      artist?: string;
      current?: { title?: string };
      trackinfo?: Array<{
        title?: string;
        duration?: number;
        file?: Record<string, string> | null;
      }>;
    };

    const albumArtist = typeof parsed.artist === 'string' ? parsed.artist.trim() : undefined;
    const albumTitle = typeof parsed.current?.title === 'string' ? parsed.current.title.trim() : undefined;

    for (const track of parsed.trackinfo ?? []) {
      if (results.length >= MAX_FEED_ITEMS) break;
      if (!track?.file || typeof track.file !== 'object') continue;
      // Pick highest-quality mp3 entry exposed in track.file
      const mp3Url = track.file['mp3-v0'] || track.file['mp3-128'] || Object.values(track.file)[0];
      if (!mp3Url || typeof mp3Url !== 'string') continue;
      const resolved = safeResolveHttpUrl(mp3Url, baseUrl);
      if (!resolved) continue;
      results.push({
        url: resolved,
        title: typeof track.title === 'string' ? track.title.trim() : albumTitle,
        artist: albumArtist,
        album: albumTitle,
        artworkUrl: fallbackArtwork ?? undefined,
        durationLabel: formatSecondsLabel(track.duration),
        availability: 'full',
        sourceNote: 'Extracted from embedded album player',
        priority: scoreMediaUrl(resolved, 'audio/mpeg') + 18,
      });
    }
  } catch {
    // ignore malformed data-tralbum attribute
  }

  return results;
}

/**
 * Parse an RSS or Atom podcast feed XML document to find up to 25 downloadable enclosures.
 */
export function extractMediaFromFeedXml(xml: string, baseUrl: string): PageExtractionResult {
  const feedTitle = extractTagText(xml, 'title');
  const feedAuthor = extractTagText(xml, 'itunes:author') ?? extractTagText(xml, 'author');
  const feedImageMatch = xml.match(/<itunes:image[^>]*href=["']([^"']+)["']/i);
  const feedArtwork = feedImageMatch?.[1]
    ? sanitizeArtworkUrl(feedImageMatch[1], baseUrl)
    : sanitizeArtworkUrl(extractTagText(xml.match(/<image[\s>]([\s\S]*?)<\/image>/i)?.[1] ?? '', 'url'), baseUrl);

  const candidates: ExtractedMediaCandidate[] = [];
  const seen = new Set<string>();

  const itemRe = /<(?:item|entry)[\s>]([\s\S]*?)<\/(?:item|entry)>/gi;
  let itemMatch: RegExpExecArray | null;
  while ((itemMatch = itemRe.exec(xml)) !== null) {
    if (candidates.length >= MAX_FEED_ITEMS) break;
    const itemBlock = itemMatch[1];
    const itemTitle = extractTagText(itemBlock, 'title') ?? undefined;
    const itemAuthor = extractTagText(itemBlock, 'itunes:author') ?? extractTagText(itemBlock, 'author') ?? feedAuthor ?? undefined;
    const itemDuration = extractTagText(itemBlock, 'itunes:duration') ?? undefined;
    const itemImgMatch = itemBlock.match(/<itunes:image[^>]*href=["']([^"']+)["']/i);
    const itemArtwork = (itemImgMatch?.[1] ? sanitizeArtworkUrl(itemImgMatch[1], baseUrl) : null) ?? feedArtwork ?? undefined;

    const encRe = /<(?:enclosure|link)[^>]*?(?:url|href)=["']([^"']+)["'][^>]*>/gi;
    let encMatch: RegExpExecArray | null;
    while ((encMatch = encRe.exec(itemBlock)) !== null) {
      const fullTag = encMatch[0];
      const isEnclosureLink = fullTag.toLowerCase().startsWith('<enclosure') || /rel=["']enclosure["']/i.test(fullTag);
      if (!isEnclosureLink) continue;
      const typeMatch = fullTag.match(/type=["']([^"']+)["']/i);
      const mime = typeMatch?.[1] ?? '';
      const resolved = safeResolveHttpUrl(encMatch[1], baseUrl);
      if (!resolved || seen.has(resolved)) continue;
      if (mime.startsWith('audio/') || mime.startsWith('video/') || DIRECT_MEDIA_EXT_RE.test(resolved)) {
        seen.add(resolved);
        candidates.push({
          url: resolved,
          title: itemTitle,
          artist: itemAuthor,
          album: feedTitle ?? undefined,
          artworkUrl: itemArtwork,
          durationLabel: itemDuration,
          availability: 'full',
          sourceNote: 'Podcast RSS feed episode',
          priority: scoreMediaUrl(resolved, mime) + 5,
        });
        break;
      }
    }
  }

  // Fallback: top-level <enclosure> or <media:content>
  if (candidates.length === 0) {
    const genericRe = /<(?:enclosure|media:content)[^>]*url=["']([^"']+)["'][^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = genericRe.exec(xml)) !== null) {
      if (candidates.length >= MAX_FEED_ITEMS) break;
      const resolved = safeResolveHttpUrl(m[1], baseUrl);
      const typeMatch = m[0].match(/type=["']([^"']+)["']/i);
      const mime = typeMatch?.[1] ?? '';
      if (resolved && !seen.has(resolved) && (mime.startsWith('audio/') || mime.startsWith('video/') || DIRECT_MEDIA_EXT_RE.test(resolved))) {
        seen.add(resolved);
        candidates.push({
          url: resolved,
          title: feedTitle ?? undefined,
          artist: feedAuthor ?? undefined,
          artworkUrl: feedArtwork ?? undefined,
          availability: 'full',
          sourceNote: 'Extracted from media feed',
          priority: scoreMediaUrl(resolved, mime),
        });
      }
    }
  }

  return {
    pageTitle: feedTitle,
    artist: feedAuthor,
    album: feedTitle,
    artworkUrl: feedArtwork,
    candidates,
  };
}

/**
 * Parse an HTML webpage to extract embedded audio/video streams, Bandcamp-style tracks,
 * OpenGraph artwork, and page metadata.
 */
export function extractMediaFromHtml(html: string, baseUrl: string): PageExtractionResult {
  const ogTitle = extractMetaContent(html, 'property', 'og:title') ?? extractMetaContent(html, 'name', 'twitter:title');
  const pageTitle = ogTitle ?? extractTagText(html, 'title');
  const artist =
    extractMetaContent(html, 'property', 'music:musician') ??
    extractMetaContent(html, 'name', 'author') ??
    null;
  const ogImage =
    extractMetaContent(html, 'property', 'og:image:secure_url') ??
    extractMetaContent(html, 'property', 'og:image') ??
    extractMetaContent(html, 'name', 'twitter:image');
  const artworkUrl = sanitizeArtworkUrl(ogImage, baseUrl);

  const candidates: ExtractedMediaCandidate[] = [];
  const seen = new Set<string>();
  const addCandidate = (
    raw: string | null | undefined,
    sourceNote: string,
    mimeHint = '',
    bonus = 0,
    extraTitle?: string,
    extraArtist?: string,
    extraAlbum?: string,
    extraArtwork?: string | null,
    durationLabel?: string,
  ) => {
    if (!raw || candidates.length >= MAX_FEED_ITEMS) return;
    const resolved = safeResolveHttpUrl(raw, baseUrl);
    if (!resolved || seen.has(resolved)) return;
    seen.add(resolved);
    candidates.push({
      url: resolved,
      title: extraTitle ?? pageTitle ?? undefined,
      artist: extraArtist ?? artist ?? undefined,
      album: extraAlbum,
      artworkUrl: extraArtwork ?? artworkUrl ?? undefined,
      durationLabel,
      availability: 'full',
      sourceNote,
      priority: scoreMediaUrl(resolved, mimeHint) + bonus,
    });
  };

  // 1. Bandcamp-style embedded track objects (multi-track album pages)
  const tralbumTracks = extractBandcampStyleTracks(html, baseUrl, artworkUrl);
  for (const t of tralbumTracks) {
    addCandidate(t.url, t.sourceNote, 'audio/mpeg', 18, t.title, t.artist, t.album, t.artworkUrl, t.durationLabel);
  }

  // 2. OpenGraph & Twitter audio/video stream tags
  addCandidate(extractMetaContent(html, 'property', 'og:audio:secure_url'), 'Extracted from page OpenGraph audio', 'audio/mpeg', 12);
  addCandidate(extractMetaContent(html, 'property', 'og:audio'), 'Extracted from page OpenGraph audio', 'audio/mpeg', 12);
  addCandidate(extractMetaContent(html, 'name', 'twitter:player:stream'), 'Extracted from page stream metadata', '', 8);

  // 3. JSON-LD AudioObject / MusicRecording / contentUrl
  for (const item of extractJsonLdMedia(html, baseUrl, artworkUrl)) {
    if (!seen.has(item.url) && candidates.length < MAX_FEED_ITEMS) {
      seen.add(item.url);
      candidates.push({
        ...item,
        title: item.title ?? pageTitle ?? undefined,
        artist: item.artist ?? artist ?? undefined,
        artworkUrl: item.artworkUrl ?? artworkUrl ?? undefined,
        priority: item.priority + 10,
      });
    }
  }

  // 4. <audio> and <video> tags with direct src
  const mediaTagRe = /<(audio|video)[^>]*\ssrc=["']([^"']+)["'][^>]*>/gi;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = mediaTagRe.exec(html)) !== null) {
    const kind = tagMatch[1].toLowerCase();
    addCandidate(tagMatch[2], `Extracted from page <${kind}> element`, `${kind}/`, kind === 'audio' ? 15 : 5);
  }

  // 5. <source src="..." type="..."> inside <audio>/<video>
  const sourceTagRe = /<source[^>]*\ssrc=["']([^"']+)["'][^>]*>/gi;
  let srcMatch: RegExpExecArray | null;
  while ((srcMatch = sourceTagRe.exec(html)) !== null) {
    const typeMatch = srcMatch[0].match(/type=["']([^"']+)["']/i);
    const mime = typeMatch?.[1] ?? '';
    if (mime.includes('mpegurl') || mime.includes('dash+xml')) continue;
    addCandidate(srcMatch[1], 'Extracted from page media source', mime, mime.startsWith('audio/') ? 14 : 4);
  }

  // 6. Direct downloadable media links <a href="...mp3|wav|flac|...">
  const anchorRe = /<a[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let aMatch: RegExpExecArray | null;
  while ((aMatch = anchorRe.exec(html)) !== null) {
    const href = decodeHtmlEntities(aMatch[1]);
    if (DIRECT_MEDIA_EXT_RE.test(href)) {
      addCandidate(href, 'Direct media link on page', '', 0);
    }
  }

  // 7. OG video fallback (only if direct media extension)
  const ogVideo = extractMetaContent(html, 'property', 'og:video:secure_url') ?? extractMetaContent(html, 'property', 'og:video');
  if (ogVideo && DIRECT_MEDIA_EXT_RE.test(ogVideo)) {
    addCandidate(ogVideo, 'Extracted from page OpenGraph video', 'video/mp4', 0);
  }

  return {
    pageTitle,
    artist,
    album: null,
    artworkUrl,
    candidates: tralbumTracks.length > 0 ? candidates : candidates.sort((a, b) => b.priority - a.priority),
  };
}

/**
 * Extract an Apple Music / iTunes numeric track or album ID from a music.apple.com URL.
 */
export function extractAppleMusicId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'music.apple.com' && host !== 'itunes.apple.com') return null;
  const trackParam = parsed.searchParams.get('i');
  if (trackParam && /^\d{5,15}$/.test(trackParam)) return trackParam;
  const idMatch = parsed.pathname.match(/\/(?:id)?(\d{5,15})(?:\/|$)/);
  return idMatch?.[1] ?? null;
}

/**
 * Extract a Deezer numeric track ID from a deezer.com/track/{id} URL.
 */
export function extractDeezerTrackId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'deezer.com' && !host.endsWith('.deezer.com')) return null;
  const match = parsed.pathname.match(/\/track\/(\d{4,15})(?:\/|$)/i);
  return match?.[1] ?? null;
}

/**
 * Determine the official public oEmbed endpoint for recognized platforms.
 */
export function getPlatformOEmbedUrl(parsed: URL): { platform: string; oembedUrl: string } | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const encoded = encodeURIComponent(parsed.toString());

  if (host === 'youtube.com' || host === 'youtu.be' || host === 'music.youtube.com' || host.endsWith('.youtube.com')) {
    return { platform: 'YouTube', oembedUrl: `https://www.youtube.com/oembed?url=${encoded}&format=json` };
  }
  if (host === 'open.spotify.com' || host === 'spotify.com') {
    return { platform: 'Spotify', oembedUrl: `https://open.spotify.com/oembed?url=${encoded}` };
  }
  if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com')) {
    return { platform: 'SoundCloud', oembedUrl: `https://soundcloud.com/oembed?format=json&url=${encoded}` };
  }
  if (host === 'music.apple.com' || host === 'itunes.apple.com') {
    return { platform: 'Apple Music', oembedUrl: '' };
  }
  if (host === 'tidal.com' || host.endsWith('.tidal.com')) {
    return { platform: 'Tidal', oembedUrl: '' };
  }
  if (host === 'deezer.com' || host.endsWith('.deezer.com')) {
    return { platform: 'Deezer', oembedUrl: '' };
  }
  return null;
}

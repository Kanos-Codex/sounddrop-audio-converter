import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  FORMAT_BY_ID,
  SAMPLE_CLIPS,
  extractLabelFromUrl,
  isValidFormatId,
  parseTimecode,
  resolveQualityPreset,
  type AudioFormatId,
  type SampleClip,
} from '../src/shared/formats.ts';
import type { ProbeMetadata, ServerJobSnapshot, SourceKind } from '../src/types/audio.ts';
import {
  extractAppleMusicId,
  extractDeezerTrackId,
  extractMediaFromFeedXml,
  extractMediaFromHtml,
  getPlatformOEmbedUrl,
  sanitizeArtworkUrl,
  type InspectUrlResult,
  type MediaAvailability,
} from './extractors.ts';
import {
  formatSpawnBinaryError,
  resolveFfmpegBinary,
  resolveFfprobeBinary,
} from './ffmpeg.ts';
import {
  UrlValidationError,
  resolveConfinedPath,
  sanitizeDownloadFilename,
  validateRemoteMediaUrl,
} from './security.ts';

const MAX_TEXT_EXTRACT_BYTES = 2 * 1024 * 1024; // 2 MB max for HTML/RSS/JSON metadata parsing

export const MAX_MEDIA_BYTES = 100 * 1024 * 1024; // 100 MB safety ceiling
export const JOB_TTL_MS = 20 * 60 * 1000; // 20 minutes
export const MAX_CACHED_JOBS = 30;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

export const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sounddrop-'));
const SAMPLES_DIR = path.join(WORK_DIR, 'samples');
const UPLOADS_DIR = path.join(WORK_DIR, 'uploads');
const OUTPUTS_DIR = path.join(WORK_DIR, 'outputs');

for (const dir of [SAMPLES_DIR, UPLOADS_DIR, OUTPUTS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export interface ConvertRequestOptions {
  format: AudioFormatId;
  qualityId?: string;
  sampleRate?: number | null;
  channels?: number | null;
  normalize?: boolean;
  trimStart?: string;
  trimEnd?: string;
  title?: string;
  artist?: string;
  album?: string;
}

interface InternalJob extends ServerJobSnapshot {
  outputPath: string | null;
  inputPath: string | null;
  mimeType: string;
  cleanupInput: boolean;
  abortController: AbortController | null;
  listeners: Set<(snapshot: ServerJobSnapshot) => void>;
}

const jobs = new Map<string, InternalJob>();
const sampleCache = new Map<string, Promise<string>>();

function toPublicSnapshot(job: InternalJob): ServerJobSnapshot {
  return {
    id: job.id,
    phase: job.phase,
    progressPct: job.progressPct,
    title: job.title,
    artist: job.artist ?? null,
    album: job.album ?? null,
    platform: job.platform ?? null,
    artworkUrl: job.artworkUrl ?? null,
    availability: job.availability ?? 'full',
    outputFilename: job.outputFilename,
    format: job.format,
    qualityId: job.qualityId,
    qualityLabel: job.qualityLabel,
    sourceLabel: job.sourceLabel,
    sourceKind: job.sourceKind,
    downloadedBytes: job.downloadedBytes,
    totalBytes: job.totalBytes,
    sourceSizeBytes: job.sourceSizeBytes,
    outputSizeBytes: job.outputSizeBytes,
    durationSec: job.durationSec,
    sampleRate: job.sampleRate,
    channels: job.channels,
    elapsedMs: job.elapsedMs,
    realtimeSpeed: job.realtimeSpeed,
    error: job.error,
    downloadUrl: job.downloadUrl,
    streamUrl: job.streamUrl,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
  };
}

function emitJob(job: InternalJob) {
  const snap = toPublicSnapshot(job);
  for (const listener of job.listeners) {
    try {
      listener(snap);
    } catch {
      // ignore disconnected listener
    }
  }
}

export function getJobSnapshot(id: string): ServerJobSnapshot | null {
  const job = jobs.get(id);
  return job ? toPublicSnapshot(job) : null;
}

export function getJobFileInfo(id: string): { path: string; filename: string; mimeType: string; sizeBytes: number } | null {
  const job = jobs.get(id);
  if (!job || job.phase !== 'done' || !job.outputPath || !fs.existsSync(job.outputPath)) {
    return null;
  }
  const stat = fs.statSync(job.outputPath);
  return {
    path: job.outputPath,
    filename: job.outputFilename,
    mimeType: job.mimeType,
    sizeBytes: stat.size,
  };
}

export function subscribeToJob(id: string, listener: (snap: ServerJobSnapshot) => void): (() => void) | null {
  const job = jobs.get(id);
  if (!job) return null;
  job.listeners.add(listener);
  // Emit current snapshot immediately
  listener(toPublicSnapshot(job));
  return () => {
    job.listeners.delete(listener);
  };
}

export function cancelAndRemoveJob(id: string): boolean {
  const job = jobs.get(id);
  if (!job) return false;
  if (job.phase === 'downloading' || job.phase === 'converting' || job.phase === 'queued') {
    job.phase = 'cancelled';
    job.error = 'Cancelled';
    job.abortController?.abort();
    emitJob(job);
  }
  if (job.outputPath) {
    fs.rm(job.outputPath, { force: true }, () => {});
  }
  if (job.cleanupInput && job.inputPath) {
    fs.rm(job.inputPath, { force: true }, () => {});
  }
  jobs.delete(id);
  return true;
}

// Periodic cleanup of expired temp job files
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    const expired = now - job.createdAt > JOB_TTL_MS;
    if (expired && job.phase !== 'downloading' && job.phase !== 'converting') {
      cancelAndRemoveJob(id);
    }
  }
  if (jobs.size > MAX_CACHED_JOBS) {
    const completed = Array.from(jobs.values())
      .filter((j) => j.phase === 'done' || j.phase === 'error' || j.phase === 'cancelled')
      .sort((a, b) => a.createdAt - b.createdAt);
    while (jobs.size > MAX_CACHED_JOBS && completed.length > 0) {
      const oldest = completed.shift();
      if (oldest) cancelAndRemoveJob(oldest.id);
    }
  }
}, 60_000);
cleanupInterval.unref();

/**
 * Safely sanitize conversion options before passing to FFmpeg args.
 */
export function normalizeConvertOptions(raw: Partial<ConvertRequestOptions>): ConvertRequestOptions {
  const format: AudioFormatId = isValidFormatId(raw.format) ? raw.format : 'mp3';
  const spec = FORMAT_BY_ID[format];
  const preset = resolveQualityPreset(format, raw.qualityId);

  let sampleRate: number | null = null;
  if (typeof raw.sampleRate === 'number' && spec.supportedSampleRates.includes(raw.sampleRate)) {
    sampleRate = raw.sampleRate;
  }

  let channels: number | null = null;
  if (raw.channels === 1 || raw.channels === 2) {
    channels = raw.channels;
  }

  const trimStartStr = typeof raw.trimStart === 'string' ? raw.trimStart.trim() : '';
  const trimEndStr = typeof raw.trimEnd === 'string' ? raw.trimEnd.trim() : '';
  const startSec = parseTimecode(trimStartStr);
  const endSec = parseTimecode(trimEndStr);
  if (Number.isNaN(startSec)) {
    throw new UrlValidationError('Invalid trim start time. Use MM:SS or seconds (e.g., 0:05).');
  }
  if (Number.isNaN(endSec)) {
    throw new UrlValidationError('Invalid trim end time. Use MM:SS or seconds (e.g., 0:20).');
  }
  if (startSec !== null && endSec !== null && endSec <= startSec) {
    throw new UrlValidationError('Trim end time must be greater than the start time.');
  }

  return {
    format,
    qualityId: preset.id,
    sampleRate,
    channels,
    normalize: Boolean(raw.normalize),
    trimStart: trimStartStr,
    trimEnd: trimEndStr,
    title: typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '',
    artist: typeof raw.artist === 'string' ? raw.artist.trim().slice(0, 120) : '',
    album: typeof raw.album === 'string' ? raw.album.trim().slice(0, 120) : '',
  };
}

/**
 * Run ffprobe on a local file to inspect real audio stream metadata.
 */
export async function probeLocalFile(filePath: string, sourceLabel: string, sourceKind: SourceKind): Promise<ProbeMetadata> {
  const stat = await fs.promises.stat(filePath);

  const stdout = await new Promise<string>((resolve, reject) => {
    const args = [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      '-select_streams', 'a:0',
      filePath,
    ];
    const child = spawn(resolveFfprobeBinary(), args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on('data', (chunk) => outChunks.push(chunk));
    child.stderr.on('data', (chunk) => errChunks.push(chunk));
    child.on('error', (err) => reject(new UrlValidationError(formatSpawnBinaryError(err, 'ffprobe'), 500)));
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new UrlValidationError(Buffer.concat(errChunks).toString('utf8').trim() || 'Could not read media stream.'));
      } else {
        resolve(Buffer.concat(outChunks).toString('utf8'));
      }
    });
  });

  let data: {
    streams?: Array<{ codec_name?: string; sample_rate?: string; channels?: number; bit_rate?: string; duration?: string }>;
    format?: { duration?: string; bit_rate?: string; format_name?: string; tags?: Record<string, string> };
  };
  try {
    data = JSON.parse(stdout);
  } catch {
    throw new UrlValidationError('The file does not appear to contain valid audio metadata.');
  }

  const audioStream = data.streams?.[0];
  if (!audioStream) {
    throw new UrlValidationError('No audio track was found in this link or file.');
  }

  const durationRaw = audioStream.duration ?? data.format?.duration;
  const durationSec = durationRaw ? Number.parseFloat(durationRaw) : null;
  const sampleRate = audioStream.sample_rate ? Number.parseInt(audioStream.sample_rate, 10) : null;
  const bitrateRaw = audioStream.bit_rate ?? data.format?.bit_rate;
  const sourceBitrateKbps = bitrateRaw ? Math.round(Number.parseInt(bitrateRaw, 10) / 1000) : null;
  const tagTitle = data.format?.tags?.title ?? data.format?.tags?.TITLE;

  return {
    title: tagTitle?.trim() || (sourceKind === 'url' ? extractLabelFromUrl(sourceLabel) : path.basename(sourceLabel).replace(/\.[^.]+$/, '')),
    sourceLabel,
    sourceKind,
    durationSec: durationSec && Number.isFinite(durationSec) ? durationSec : null,
    sampleRate: sampleRate && Number.isFinite(sampleRate) ? sampleRate : null,
    channels: typeof audioStream.channels === 'number' ? audioStream.channels : null,
    sourceCodec: audioStream.codec_name ?? null,
    sourceBitrateKbps: sourceBitrateKbps && Number.isFinite(sourceBitrateKbps) ? sourceBitrateKbps : null,
    sizeBytes: stat.size,
    formatName: data.format?.format_name ?? null,
  };
}

interface ResolvedMediaStream {
  response: Response;
  finalUrl: string;
  extractedTitle?: string;
  extractedArtist?: string;
  extractedAlbum?: string;
  extractedArtwork?: string | null;
  platform?: string | null;
  availability?: MediaAvailability;
  sourceNote?: string;
}

async function readResponseTextCapped(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
          break;
        }
        chunks.push(value);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchRawWithRedirects(
  rawUrl: string,
  signal: AbortSignal,
  acceptHeader: string,
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await validateRemoteMediaUrl(currentUrl);
    const response = await fetch(validated.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'Sounddrop-AudioConverter/1.0',
        Accept: acceptHeader,
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new UrlValidationError('The remote server sent an empty redirect.', 502);
      }
      currentUrl = new URL(location, validated.toString()).toString();
      continue;
    }

    if (!response.ok) {
      throw new UrlValidationError(
        `Remote server returned HTTP ${response.status}. Verify the link is publicly accessible.`,
        502,
      );
    }

    return { response, finalUrl: validated.toString() };
  }

  throw new UrlValidationError('Too many redirects while fetching that link.', 502);
}

async function fetchPlatformOEmbedMeta(
  oembedUrl: string,
  signal: AbortSignal,
): Promise<{ title?: string; authorName?: string; artworkUrl?: string | null } | null> {
  if (!oembedUrl) return null;
  try {
    const { response } = await fetchRawWithRedirects(oembedUrl, signal, 'application/json');
    const text = await readResponseTextCapped(response, 256 * 1024);
    const json = JSON.parse(text) as { title?: unknown; author_name?: unknown; thumbnail_url?: unknown };
    return {
      title: typeof json.title === 'string' && json.title.trim() ? json.title.trim() : undefined,
      authorName: typeof json.author_name === 'string' && json.author_name.trim() ? json.author_name.trim() : undefined,
      artworkUrl: sanitizeArtworkUrl(json.thumbnail_url),
    };
  } catch {
    return null;
  }
}

async function resolveAppleMusicPreview(
  parsed: URL,
  signal: AbortSignal,
): Promise<{ previewUrl: string; title?: string; artist?: string; album?: string; artworkUrl?: string | null } | null> {
  const id = extractAppleMusicId(parsed);
  if (!id) return null;
  try {
    const lookupUrl = `https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}`;
    const { response } = await fetchRawWithRedirects(lookupUrl, signal, 'application/json');
    const text = await readResponseTextCapped(response, 512 * 1024);
    const json = JSON.parse(text) as {
      results?: Array<{
        previewUrl?: string;
        trackName?: string;
        collectionName?: string;
        artistName?: string;
        artworkUrl100?: string;
      }>;
    };
    const match = json.results?.find((r) => typeof r.previewUrl === 'string' && /^https?:\/\//i.test(r.previewUrl));
    if (!match?.previewUrl) return null;
    const hiResArt = match.artworkUrl100?.replace(/100x100bb/i, '300x300bb');
    return {
      previewUrl: match.previewUrl,
      title: match.trackName ?? match.collectionName,
      artist: match.artistName,
      album: match.collectionName,
      artworkUrl: sanitizeArtworkUrl(hiResArt ?? match.artworkUrl100),
    };
  } catch {
    return null;
  }
}

async function resolveDeezerPreview(
  parsed: URL,
  signal: AbortSignal,
): Promise<{ previewUrl: string; title?: string; artist?: string; album?: string; artworkUrl?: string | null } | null> {
  const id = extractDeezerTrackId(parsed);
  if (!id) return null;
  try {
    const lookupUrl = `https://api.deezer.com/track/${encodeURIComponent(id)}`;
    const { response } = await fetchRawWithRedirects(lookupUrl, signal, 'application/json');
    const text = await readResponseTextCapped(response, 256 * 1024);
    const json = JSON.parse(text) as {
      title?: string;
      preview?: string;
      artist?: { name?: string };
      album?: { title?: string; cover_medium?: string; cover?: string };
    };
    if (typeof json.preview !== 'string' || !/^https?:\/\//i.test(json.preview)) return null;
    return {
      previewUrl: json.preview,
      title: typeof json.title === 'string' ? json.title : undefined,
      artist: typeof json.artist?.name === 'string' ? json.artist.name : undefined,
      album: typeof json.album?.title === 'string' ? json.album.title : undefined,
      artworkUrl: sanitizeArtworkUrl(json.album?.cover_medium ?? json.album?.cover),
    };
  } catch {
    return null;
  }
}

/**
 * Inspect any online link without throwing on protected streaming platforms.
 * Returns direct, preview, multi-track list, or metadata_only status with safe artwork and creator info.
 */
export async function inspectRemoteUrl(rawUrl: string): Promise<InspectUrlResult> {
  const initialValidated = await validateRemoteMediaUrl(rawUrl);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);

  try {
    // 1. Official Apple Music 30s preview
    const applePreview = await resolveAppleMusicPreview(initialValidated, controller.signal);
    if (applePreview) {
      return {
        status: 'preview',
        url: applePreview.previewUrl,
        title: applePreview.title || extractLabelFromUrl(rawUrl),
        artist: applePreview.artist ?? null,
        album: applePreview.album ?? null,
        platform: 'Apple Music',
        artworkUrl: applePreview.artworkUrl ?? null,
        sourceNote: 'Official 30s preview · Apple Music',
        message: 'Official 30-second public preview clip ready to convert.',
        candidates: [
          {
            url: applePreview.previewUrl,
            title: applePreview.title,
            artist: applePreview.artist,
            album: applePreview.album,
            artworkUrl: applePreview.artworkUrl ?? undefined,
            durationLabel: '00:30',
            availability: 'preview',
            sourceNote: 'Official 30s preview · Apple Music',
            priority: 100,
          },
        ],
      };
    }

    // 2. Official Deezer 30s preview
    const deezerPreview = await resolveDeezerPreview(initialValidated, controller.signal);
    if (deezerPreview) {
      return {
        status: 'preview',
        url: deezerPreview.previewUrl,
        title: deezerPreview.title || extractLabelFromUrl(rawUrl),
        artist: deezerPreview.artist ?? null,
        album: deezerPreview.album ?? null,
        platform: 'Deezer',
        artworkUrl: deezerPreview.artworkUrl ?? null,
        sourceNote: 'Official 30s preview · Deezer',
        message: 'Official 30-second public preview clip ready to convert.',
        candidates: [
          {
            url: deezerPreview.previewUrl,
            title: deezerPreview.title,
            artist: deezerPreview.artist,
            album: deezerPreview.album,
            artworkUrl: deezerPreview.artworkUrl ?? undefined,
            durationLabel: '00:30',
            availability: 'preview',
            sourceNote: 'Official 30s preview · Deezer',
            priority: 100,
          },
        ],
      };
    }

    // 3. Check official oEmbed metadata for streaming services
    const platformInfo = getPlatformOEmbedUrl(initialValidated);
    const oembedMeta = platformInfo?.oembedUrl
      ? await fetchPlatformOEmbedMeta(platformInfo.oembedUrl, controller.signal)
      : null;

    // 4. Attempt fetching the target page / feed / direct stream
    let response: Response;
    let finalUrl: string;
    try {
      ({ response, finalUrl } = await fetchRawWithRedirects(
        initialValidated.toString(),
        controller.signal,
        'audio/*,video/*,application/rss+xml,application/xml,text/xml,text/html;q=0.8,application/octet-stream;q=0.9,*/*;q=0.5',
      ));
    } catch {
      if (platformInfo) {
        return {
          status: 'metadata_only',
          url: initialValidated.toString(),
          title: oembedMeta?.title || `${platformInfo.platform} Link`,
          artist: oembedMeta?.authorName ?? null,
          album: null,
          platform: platformInfo.platform,
          artworkUrl: oembedMeta?.artworkUrl ?? null,
          sourceNote: `${platformInfo.platform} · Protected stream`,
          message: `${platformInfo.platform} does not expose a direct downloadable audio file for this link. Record tab audio or upload a local file instead.`,
          candidates: [],
        };
      }
      throw new UrlValidationError('Could not reach that link. Confirm the URL is public and try again.', 502);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml');
    const isFeed =
      contentType.includes('rss+xml') ||
      contentType.includes('atom+xml') ||
      contentType.includes('application/xml') ||
      contentType.includes('text/xml') ||
      /\.(rss|xml)(?:[?#]|$)/i.test(finalUrl);

    if (!isHtml && !isFeed) {
      await response.body?.cancel();
      return {
        status: 'direct',
        url: finalUrl,
        title: oembedMeta?.title || extractLabelFromUrl(finalUrl),
        artist: oembedMeta?.authorName ?? null,
        album: null,
        platform: platformInfo?.platform ?? null,
        artworkUrl: oembedMeta?.artworkUrl ?? null,
        sourceNote: 'Direct media file',
        message: 'Direct audio/video stream ready to convert.',
        candidates: [
          {
            url: finalUrl,
            title: oembedMeta?.title || extractLabelFromUrl(finalUrl),
            artist: oembedMeta?.authorName,
            artworkUrl: oembedMeta?.artworkUrl ?? undefined,
            availability: 'full',
            sourceNote: 'Direct media file',
            priority: 100,
          },
        ],
      };
    }

    const bodyText = await readResponseTextCapped(response, MAX_TEXT_EXTRACT_BYTES);
    const extracted = isFeed
      ? extractMediaFromFeedXml(bodyText, finalUrl)
      : extractMediaFromHtml(bodyText, finalUrl);

    if (extracted.candidates.length > 1) {
      return {
        status: 'multi',
        url: finalUrl,
        title: oembedMeta?.title || extracted.pageTitle || extractLabelFromUrl(finalUrl),
        artist: oembedMeta?.authorName || extracted.artist || null,
        album: extracted.album ?? null,
        platform: platformInfo?.platform ?? (isFeed ? 'Podcast RSS' : 'Web Page'),
        artworkUrl: oembedMeta?.artworkUrl || extracted.artworkUrl || null,
        sourceNote: isFeed ? 'Podcast RSS feed' : 'Embedded tracks found',
        message: `Found ${extracted.candidates.length} playable audio items. Pick which ones to queue.`,
        candidates: extracted.candidates,
      };
    }

    if (extracted.candidates.length === 1) {
      const only = extracted.candidates[0];
      return {
        status: 'direct',
        url: only.url,
        title: only.title || oembedMeta?.title || extracted.pageTitle || extractLabelFromUrl(only.url),
        artist: only.artist || oembedMeta?.authorName || extracted.artist || null,
        album: only.album || extracted.album || null,
        platform: platformInfo?.platform ?? (isFeed ? 'Podcast RSS' : 'Web Page'),
        artworkUrl: only.artworkUrl || oembedMeta?.artworkUrl || extracted.artworkUrl || null,
        sourceNote: only.sourceNote,
        message: 'Embedded audio stream found and ready to convert.',
        candidates: extracted.candidates,
      };
    }

    if (platformInfo) {
      return {
        status: 'metadata_only',
        url: initialValidated.toString(),
        title: oembedMeta?.title || extracted.pageTitle || `${platformInfo.platform} Link`,
        artist: oembedMeta?.authorName || extracted.artist || null,
        album: null,
        platform: platformInfo.platform,
        artworkUrl: oembedMeta?.artworkUrl || extracted.artworkUrl || null,
        sourceNote: `${platformInfo.platform} · Protected stream`,
        message: `${platformInfo.platform} protects full tracks behind streaming playback instead of exposing a direct downloadable file. Record tab audio or upload a local file instead.`,
        candidates: [],
      };
    }

    return {
      status: 'metadata_only',
      url: finalUrl,
      title: extracted.pageTitle || extractLabelFromUrl(finalUrl),
      artist: extracted.artist || null,
      album: null,
      platform: 'Web Page',
      artworkUrl: extracted.artworkUrl || null,
      sourceNote: 'No direct audio found',
      message: 'No directly downloadable audio or video stream was found on this web page. Try Record tab audio or upload a local file.',
      candidates: [],
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Safely resolve direct media links, HTML pages with embedded audio/video, RSS podcast feeds,
 * Apple Music / Deezer official 30s previews, and streaming platform metadata.
 */
async function fetchWithValidatedRedirects(rawUrl: string, signal: AbortSignal): Promise<ResolvedMediaStream> {
  const initialValidated = await validateRemoteMediaUrl(rawUrl);

  const applePreview = await resolveAppleMusicPreview(initialValidated, signal);
  if (applePreview) {
    const { response, finalUrl } = await fetchRawWithRedirects(
      applePreview.previewUrl,
      signal,
      'audio/*,application/octet-stream;q=0.9,*/*;q=0.5',
    );
    return {
      response,
      finalUrl,
      extractedTitle: applePreview.title,
      extractedArtist: applePreview.artist,
      extractedAlbum: applePreview.album,
      extractedArtwork: applePreview.artworkUrl,
      platform: 'Apple Music',
      availability: 'preview',
      sourceNote: 'Official 30s preview · Apple Music',
    };
  }

  const deezerPreview = await resolveDeezerPreview(initialValidated, signal);
  if (deezerPreview) {
    const { response, finalUrl } = await fetchRawWithRedirects(
      deezerPreview.previewUrl,
      signal,
      'audio/*,application/octet-stream;q=0.9,*/*;q=0.5',
    );
    return {
      response,
      finalUrl,
      extractedTitle: deezerPreview.title,
      extractedArtist: deezerPreview.artist,
      extractedAlbum: deezerPreview.album,
      extractedArtwork: deezerPreview.artworkUrl,
      platform: 'Deezer',
      availability: 'preview',
      sourceNote: 'Official 30s preview · Deezer',
    };
  }

  const platformInfo = getPlatformOEmbedUrl(initialValidated);
  const oembedMeta = platformInfo?.oembedUrl
    ? await fetchPlatformOEmbedMeta(platformInfo.oembedUrl, signal)
    : null;

  let response: Response;
  let finalUrl: string;
  try {
    ({ response, finalUrl } = await fetchRawWithRedirects(
      initialValidated.toString(),
      signal,
      'audio/*,video/*,application/rss+xml,application/xml,text/xml,text/html;q=0.8,application/octet-stream;q=0.9,*/*;q=0.5',
    ));
  } catch (err) {
    if (platformInfo) {
      const named = oembedMeta?.title
        ? `“${oembedMeta.title}”${oembedMeta.authorName ? ` by ${oembedMeta.authorName}` : ''} (${platformInfo.platform})`
        : platformInfo.platform;
      throw new UrlValidationError(
        `${named} does not expose a direct public audio download. Use Record tab audio or upload a local file.`,
        422,
      );
    }
    throw err;
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml');
  const isFeed =
    contentType.includes('rss+xml') ||
    contentType.includes('atom+xml') ||
    contentType.includes('application/xml') ||
    contentType.includes('text/xml') ||
    /\.(rss|xml)(?:[?#]|$)/i.test(finalUrl);

  if (isHtml || isFeed) {
    const bodyText = await readResponseTextCapped(response, MAX_TEXT_EXTRACT_BYTES);
    const extracted = isFeed
      ? extractMediaFromFeedXml(bodyText, finalUrl)
      : extractMediaFromHtml(bodyText, finalUrl);

    for (const candidate of extracted.candidates.slice(0, 3)) {
      try {
        const mediaFetch = await fetchRawWithRedirects(
          candidate.url,
          signal,
          'audio/*,video/*,application/octet-stream;q=0.9,*/*;q=0.5',
        );
        const mediaType = (mediaFetch.response.headers.get('content-type') || '').toLowerCase();
        if (mediaType.includes('text/html') || mediaType.includes('application/xhtml')) {
          await mediaFetch.response.body?.cancel();
          continue;
        }
        return {
          response: mediaFetch.response,
          finalUrl: mediaFetch.finalUrl,
          extractedTitle: candidate.title || oembedMeta?.title || extracted.pageTitle || undefined,
          extractedArtist: candidate.artist || oembedMeta?.authorName || extracted.artist || undefined,
          extractedAlbum: candidate.album || extracted.album || undefined,
          extractedArtwork: candidate.artworkUrl || oembedMeta?.artworkUrl || extracted.artworkUrl || null,
          platform: platformInfo?.platform ?? (isFeed ? 'Podcast RSS' : 'Web Page'),
          availability: 'full',
          sourceNote: candidate.sourceNote,
        };
      } catch {
        // try next extracted media candidate
      }
    }

    if (platformInfo) {
      const displayTitle = oembedMeta?.title || extracted.pageTitle;
      const label = displayTitle
        ? `Found “${displayTitle}”${oembedMeta?.authorName ? ` by ${oembedMeta.authorName}` : ''} on ${platformInfo.platform}, but ${platformInfo.platform}`
        : platformInfo.platform;
      throw new UrlValidationError(
        `${label} protects full tracks behind streaming playback. Use Record tab audio or upload a local file instead.`,
        422,
      );
    }

    throw new UrlValidationError(
      'No directly downloadable audio or video stream was found on that web page. Try Record tab audio or upload a local file.',
      422,
    );
  }

  return {
    response,
    finalUrl,
    extractedTitle: oembedMeta?.title,
    extractedArtist: oembedMeta?.authorName,
    extractedArtwork: oembedMeta?.artworkUrl ?? null,
    platform: platformInfo?.platform ?? null,
    availability: 'full',
  };
}

/**
 * Download remote media stream to a confined temporary file while emitting progress.
 */
async function downloadRemoteToTemp(
  rawUrl: string,
  destPath: string,
  signal: AbortSignal,
  onProgress?: (downloaded: number, total: number | null) => void,
): Promise<{
  sizeBytes: number;
  finalUrl: string;
  extractedTitle?: string;
  extractedArtist?: string;
  extractedAlbum?: string;
  extractedArtwork?: string | null;
  platform?: string | null;
  availability?: MediaAvailability;
  sourceNote?: string;
}> {
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), DOWNLOAD_TIMEOUT_MS);
  const onParentAbort = () => timeoutController.abort();
  signal.addEventListener('abort', onParentAbort, { once: true });

  try {
    const resolved = await fetchWithValidatedRedirects(rawUrl, timeoutController.signal);
    const { response, finalUrl } = resolved;
    const contentLengthHeader = response.headers.get('content-length');
    const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : null;
    if (totalBytes && totalBytes > MAX_MEDIA_BYTES) {
      await response.body?.cancel();
      throw new UrlValidationError(`File exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB conversion limit.`, 413);
    }
    if (!response.body) {
      throw new UrlValidationError('The remote server returned an empty response body.', 502);
    }

    let downloaded = 0;
    const writeStream = fs.createWriteStream(destPath);
    const nodeStream = Readable.fromWeb(response.body as unknown as import('node:stream/web').ReadableStream);

    nodeStream.on('data', (chunk: Buffer) => {
      downloaded += chunk.length;
      if (downloaded > MAX_MEDIA_BYTES) {
        timeoutController.abort();
        nodeStream.destroy(new UrlValidationError(`File exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB conversion limit.`, 413));
        return;
      }
      onProgress?.(downloaded, totalBytes && Number.isFinite(totalBytes) ? totalBytes : null);
    });

    await pipeline(nodeStream, writeStream);
    return {
      sizeBytes: downloaded,
      finalUrl,
      extractedTitle: resolved.extractedTitle,
      extractedArtist: resolved.extractedArtist,
      extractedAlbum: resolved.extractedAlbum,
      extractedArtwork: resolved.extractedArtwork,
      platform: resolved.platform,
      availability: resolved.availability,
      sourceNote: resolved.sourceNote,
    };
  } catch (err) {
    fs.rm(destPath, { force: true }, () => {});
    if (signal.aborted) {
      throw new UrlValidationError('Cancelled', 499);
    }
    if (err instanceof UrlValidationError) {
      throw err;
    }
    if (timeoutController.signal.aborted) {
      throw new UrlValidationError('Downloading that link timed out. Try a faster mirror or upload the file locally.', 504);
    }
    throw new UrlValidationError('Could not download media from that link. Confirm the URL is reachable and public.', 502);
  } finally {
    clearTimeout(timeoutId);
    signal.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Generate a real stereo WAV reference clip via FFmpeg lavfi so demo online links convert identically to user files.
 */
export function ensureSampleAudioFile(sampleId: string): Promise<string> {
  const clip = SAMPLE_CLIPS.find((c) => c.id === sampleId);
  if (!clip) {
    return Promise.reject(new UrlValidationError('Unknown studio reference clip.', 404));
  }

  const existing = sampleCache.get(sampleId);
  if (existing) return existing;

  const targetPath = resolveConfinedPath(SAMPLES_DIR, `${clip.id}.wav`);
  const promise = new Promise<string>((resolve, reject) => {
    if (fs.existsSync(targetPath)) {
      resolve(targetPath);
      return;
    }
    const filterExpr = buildSampleLavfiExpr(clip);
    const sampleRate = clip.id === 'analog-pulse' || clip.id === 'plucked-arp' ? '48000' : '44100';
    const args = [
      '-y',
      '-v', 'error',
      '-f', 'lavfi',
      '-i', filterExpr,
      '-t', String(clip.durationSec),
      '-ar', sampleRate,
      '-ac', '2',
      '-c:a', 'pcm_s16le',
      '-metadata', `title=${clip.title}`,
      '-metadata', `artist=${clip.artist}`,
      '-metadata', `album=${clip.album}`,
      targetPath,
    ];
    const child = spawn(resolveFfmpegBinary(), args, { shell: false, stdio: ['ignore', 'ignore', 'pipe'] });
    const errChunks: Buffer[] = [];
    child.stderr.on('data', (d) => errChunks.push(d));
    child.on('error', (err) => {
      sampleCache.delete(sampleId);
      reject(new Error(formatSpawnBinaryError(err, 'ffmpeg')));
    });
    child.on('close', (code) => {
      if (code !== 0) {
        sampleCache.delete(sampleId);
        reject(new Error(Buffer.concat(errChunks).toString('utf8') || 'Failed to synthesize reference sample.'));
      } else {
        resolve(targetPath);
      }
    });
  });

  sampleCache.set(sampleId, promise);
  return promise;
}

function buildSampleLavfiExpr(clip: SampleClip): string {
  switch (clip.id) {
    case 'rhodes-warmth':
      // Lush stereo major-7th electric piano chord pulsing smoothly
      return 'aevalsrc=0.18*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.5*t))+0.14*sin(2*PI*277.18*t)*(0.65+0.35*sin(2*PI*0.33*t))+0.12*sin(2*PI*329.63*t)+0.10*sin(2*PI*415.30*t)*exp(-mod(t\\,2)*0.9)|0.18*sin(2*PI*220.4*t)*(0.6+0.4*cos(2*PI*0.5*t))+0.14*sin(2*PI*277.6*t)+0.12*sin(2*PI*330.1*t)*(0.65+0.35*cos(2*PI*0.33*t))+0.10*sin(2*PI*415.8*t)*exp(-mod(t\\,2)*0.9):s=44100:d=' + clip.durationSec;
    case 'analog-pulse':
      // Punchy kick + warm bassline + hi-hat shimmer
      return 'aevalsrc=0.45*sin(2*PI*(55+110*exp(-mod(t\\,0.5)*28))*t)*exp(-mod(t\\,0.5)*8)+0.22*sin(2*PI*110*t)*exp(-mod(t+0.25\\,0.5)*7)+0.08*sin(2*PI*880*t)*exp(-mod(t\\,0.25)*35)|0.45*sin(2*PI*(55+110*exp(-mod(t\\,0.5)*28))*t)*exp(-mod(t\\,0.5)*8)+0.22*sin(2*PI*164.81*t)*exp(-mod(t+0.25\\,0.5)*7)+0.08*sin(2*PI*1174.66*t)*exp(-mod(t+0.125\\,0.25)*35):s=48000:d=' + clip.durationSec;
    case 'tape-horizon':
      // Slow-evolving stereo ambient pad
      return 'aevalsrc=0.17*sin(2*PI*130.81*t)*(0.5+0.5*sin(2*PI*0.18*t))+0.13*sin(2*PI*196*t)*(0.55+0.45*sin(2*PI*0.11*t))+0.11*sin(2*PI*246.94*t)*(0.5+0.5*cos(2*PI*0.21*t))|0.17*sin(2*PI*131.2*t)*(0.5+0.5*cos(2*PI*0.16*t))+0.13*sin(2*PI*196.4*t)*(0.55+0.45*sin(2*PI*0.13*t))+0.11*sin(2*PI*293.66*t)*(0.5+0.5*sin(2*PI*0.19*t)):s=44100:d=' + clip.durationSec;
    case 'plucked-arp':
    default:
      // Melodic rhythmic arpeggio
      return 'aevalsrc=0.28*sin(2*PI*(261.63+130.81*floor(mod(t*4\\,4)))*t)*exp(-mod(t*4\\,1)*6.5)+0.10*sin(2*PI*523.25*t)*exp(-mod(t*2\\,1)*4)|0.28*sin(2*PI*(329.63+98.0*floor(mod(t*4+1\\,4)))*t)*exp(-mod(t*4\\,1)*6.5)+0.10*sin(2*PI*392.0*t)*exp(-mod(t*2+0.5\\,1)*4):s=48000:d=' + clip.durationSec;
  }
}

/**
 * Probe an online URL by downloading it temporarily (confined) and inspecting via ffprobe.
 */
export async function probeRemoteUrl(rawUrl: string): Promise<ProbeMetadata> {
  await validateRemoteMediaUrl(rawUrl);
  const tempPath = resolveConfinedPath(UPLOADS_DIR, `probe-${crypto.randomUUID()}.bin`);
  const controller = new AbortController();
  try {
    const resolved = await downloadRemoteToTemp(rawUrl, tempPath, controller.signal);
    const meta = await probeLocalFile(tempPath, resolved.finalUrl, 'url');
    return {
      ...meta,
      title: resolved.extractedTitle || meta.title,
      artist: resolved.extractedArtist ?? null,
      album: resolved.extractedAlbum ?? null,
      platform: resolved.platform ?? null,
      artworkUrl: resolved.extractedArtwork ?? null,
      availability: resolved.availability ?? 'full',
      sourceLabel: resolved.sourceNote || meta.sourceLabel,
    };
  } finally {
    fs.rm(tempPath, { force: true }, () => {});
  }
}

/**
 * Build allowlisted FFmpeg CLI arguments for a conversion job.
 */
function buildFfmpegArgs(inputPath: string, outputPath: string, opts: ConvertRequestOptions): string[] {
  const spec = FORMAT_BY_ID[opts.format];
  const preset = resolveQualityPreset(opts.format, opts.qualityId);
  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1'];

  const startSec = parseTimecode(opts.trimStart);
  const endSec = parseTimecode(opts.trimEnd);
  if (startSec !== null && !Number.isNaN(startSec) && startSec > 0) {
    args.push('-ss', String(startSec));
  }

  args.push('-i', inputPath);

  if (endSec !== null && !Number.isNaN(endSec)) {
    if (startSec !== null && !Number.isNaN(startSec) && startSec > 0) {
      args.push('-t', String(endSec - startSec));
    } else {
      args.push('-to', String(endSec));
    }
  }

  // Strip video stream so video URLs/files cleanly extract audio only
  args.push('-vn', '-map', '0:a:0');

  if (opts.normalize) {
    args.push('-af', 'loudnorm=I=-14:TP=-1.5:LRA=11');
  }

  args.push('-c:a', spec.ffmpegCodec);

  if (opts.format === 'mp3') {
    if (preset.vbrQuality !== undefined) {
      args.push('-q:a', String(preset.vbrQuality));
    } else if (preset.bitrateKbps) {
      args.push('-b:a', `${preset.bitrateKbps}k`);
    }
  } else if (opts.format === 'flac') {
    args.push('-compression_level', String(preset.compressionLevel ?? 5));
  } else if (opts.format === 'm4a') {
    args.push('-b:a', `${preset.bitrateKbps ?? 192}k`, '-movflags', '+faststart');
  } else if (opts.format === 'alac') {
    args.push('-movflags', '+faststart');
  } else if (opts.format === 'ogg') {
    args.push('-q:a', String(preset.vbrQuality ?? 7));
  } else if (opts.format === 'opus') {
    args.push('-b:a', `${preset.bitrateKbps ?? 128}k`);
    args.push('-ar', '48000');
  }

  if (opts.format !== 'opus' && opts.sampleRate) {
    args.push('-ar', String(opts.sampleRate));
  }

  if (opts.channels) {
    args.push('-ac', String(opts.channels));
  }

  if (spec.containerFormat) {
    args.push('-f', spec.containerFormat);
  }

  if (opts.title) args.push('-metadata', `title=${opts.title}`);
  if (opts.artist) args.push('-metadata', `artist=${opts.artist}`);
  if (opts.album) args.push('-metadata', `album=${opts.album}`);

  args.push(outputPath);
  return args;
}

/**
 * Run FFmpeg conversion and update job snapshot progress in real time.
 */
async function executeConversionJob(job: InternalJob, opts: ConvertRequestOptions): Promise<void> {
  if (!job.inputPath) {
    throw new UrlValidationError('Missing input media file.');
  }

  const probe = await probeLocalFile(job.inputPath, job.sourceLabel, job.sourceKind);
  if (job.abortController?.signal.aborted) {
    throw new UrlValidationError('Cancelled', 499);
  }

  const startSec = parseTimecode(opts.trimStart) ?? 0;
  const endSec = parseTimecode(opts.trimEnd);
  const fullDuration = probe.durationSec ?? null;
  const effectiveDuration =
    fullDuration !== null
      ? Math.max(0.1, (endSec !== null && !Number.isNaN(endSec) ? Math.min(endSec, fullDuration) : fullDuration) - Math.max(0, startSec))
      : null;

  const finalTitle = opts.title || probe.title || job.title;
  const spec = FORMAT_BY_ID[opts.format];
  job.title = finalTitle;
  job.outputFilename = sanitizeDownloadFilename(finalTitle, spec.extension);
  job.durationSec = effectiveDuration ?? fullDuration;
  job.sampleRate = opts.format === 'opus' ? 48000 : opts.sampleRate ?? probe.sampleRate;
  job.channels = opts.channels ?? probe.channels;
  job.sourceSizeBytes = probe.sizeBytes;
  job.phase = 'converting';
  job.progressPct = job.sourceKind === 'url' ? 50 : 8;
  emitJob(job);

  const outputPath = resolveConfinedPath(OUTPUTS_DIR, `${job.id}.${spec.extension}`);
  job.outputPath = outputPath;

  const effectiveOpts: ConvertRequestOptions = { ...opts, title: finalTitle };
  const args = buildFfmpegArgs(job.inputPath, outputPath, effectiveOpts);
  const startedAt = performance.now();

  await new Promise<void>((resolve, reject) => {
    const child = spawn(resolveFfmpegBinary(), args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const errChunks: Buffer[] = [];
    let progressBuf = '';

    const onAbort = () => {
      child.kill('SIGTERM');
    };
    job.abortController?.signal.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      progressBuf += chunk.toString('utf8');
      const lines = progressBuf.split('\n');
      progressBuf = lines.pop() ?? '';
      for (const line of lines) {
        const [key, value] = line.split('=');
        if (key === 'out_time_us' && value && effectiveDuration) {
          const us = Number.parseInt(value, 10);
          if (Number.isFinite(us) && us >= 0) {
            const ratio = Math.min(1, us / 1_000_000 / effectiveDuration);
            const base = job.sourceKind === 'url' ? 50 : 8;
            job.progressPct = Math.min(99, Math.round(base + ratio * (99 - base)));
            const elapsedSec = Math.max(0.01, (performance.now() - startedAt) / 1000);
            job.realtimeSpeed = (us / 1_000_000) / elapsedSec;
            emitJob(job);
          }
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
    child.on('error', (err) => {
      job.abortController?.signal.removeEventListener('abort', onAbort);
      reject(new UrlValidationError(formatSpawnBinaryError(err, 'ffmpeg'), 500));
    });
    child.on('close', (code) => {
      job.abortController?.signal.removeEventListener('abort', onAbort);
      if (job.abortController?.signal.aborted) {
        reject(new UrlValidationError('Cancelled', 499));
        return;
      }
      if (code !== 0) {
        reject(new UrlValidationError(Buffer.concat(errChunks).toString('utf8').trim() || 'FFmpeg conversion failed.', 500));
        return;
      }
      resolve();
    });
  });

  const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
  const outStat = await fs.promises.stat(outputPath);

  job.outputSizeBytes = outStat.size;
  job.elapsedMs = elapsedMs;
  job.realtimeSpeed = job.durationSec ? job.durationSec / (elapsedMs / 1000) : null;
  job.progressPct = 100;
  job.phase = 'done';
  job.completedAt = Date.now();
  job.downloadUrl = `/api/jobs/${job.id}/download`;
  job.streamUrl = `/api/jobs/${job.id}/stream`;
  emitJob(job);
}

function createJobRecord(
  sourceKind: SourceKind,
  sourceLabel: string,
  title: string,
  opts: ConvertRequestOptions,
): InternalJob {
  const id = crypto.randomUUID();
  const spec = FORMAT_BY_ID[opts.format];
  const preset = resolveQualityPreset(opts.format, opts.qualityId);
  const job: InternalJob = {
    id,
    phase: 'queued',
    progressPct: 0,
    title: opts.title || title,
    artist: opts.artist || null,
    album: opts.album || null,
    platform: null,
    artworkUrl: null,
    availability: 'full',
    outputFilename: sanitizeDownloadFilename(opts.title || title, spec.extension),
    format: opts.format,
    qualityId: preset.id,
    qualityLabel: preset.label,
    sourceLabel,
    sourceKind,
    downloadedBytes: 0,
    totalBytes: null,
    sourceSizeBytes: null,
    outputSizeBytes: null,
    durationSec: null,
    sampleRate: opts.sampleRate ?? null,
    channels: opts.channels ?? null,
    elapsedMs: null,
    realtimeSpeed: null,
    error: null,
    downloadUrl: null,
    streamUrl: null,
    createdAt: Date.now(),
    completedAt: null,
    outputPath: null,
    inputPath: null,
    mimeType: spec.mimeType,
    cleanupInput: false,
    abortController: new AbortController(),
    listeners: new Set(),
  };
  jobs.set(id, job);
  return job;
}

export function startUrlConversionJob(rawUrl: string, rawOpts: Partial<ConvertRequestOptions>): ServerJobSnapshot {
  const opts = normalizeConvertOptions(rawOpts);
  const fallbackTitle = extractLabelFromUrl(rawUrl);
  const job = createJobRecord('url', rawUrl, fallbackTitle, opts);
  job.phase = 'downloading';
  job.progressPct = 2;

  void (async () => {
    const tempInput = resolveConfinedPath(UPLOADS_DIR, `${job.id}.input`);
    job.inputPath = tempInput;
    job.cleanupInput = true;
    try {
      const resolved = await downloadRemoteToTemp(
        rawUrl,
        tempInput,
        job.abortController!.signal,
        (downloaded, total) => {
          job.downloadedBytes = downloaded;
          job.totalBytes = total;
          if (total && total > 0) {
            job.progressPct = Math.min(48, Math.max(4, Math.round((downloaded / total) * 48)));
          } else {
            job.progressPct = Math.min(44, Math.max(6, Math.round(downloaded / (1024 * 64))));
          }
          emitJob(job);
        },
      );
      job.sourceSizeBytes = resolved.sizeBytes;
      job.sourceLabel = resolved.sourceNote || resolved.finalUrl;
      if (resolved.extractedTitle && !opts.title) {
        job.title = resolved.extractedTitle;
      }
      if (resolved.extractedArtist) job.artist = resolved.extractedArtist;
      if (resolved.extractedAlbum) job.album = resolved.extractedAlbum;
      if (resolved.extractedArtwork) job.artworkUrl = resolved.extractedArtwork;
      if (resolved.platform) job.platform = resolved.platform;
      if (resolved.availability) job.availability = resolved.availability;
      job.progressPct = 49;
      emitJob(job);
      await executeConversionJob(job, {
        ...opts,
        title: opts.title || resolved.extractedTitle || '',
        artist: opts.artist || resolved.extractedArtist || '',
        album: opts.album || resolved.extractedAlbum || '',
      });
    } catch (err) {
      if (job.phase === 'cancelled') return;
      job.phase = 'error';
      job.error = err instanceof Error ? err.message : 'Conversion failed.';
      emitJob(job);
    } finally {
      fs.rm(tempInput, { force: true }, () => {});
    }
  })();

  return toPublicSnapshot(job);
}

export function startSampleConversionJob(sampleId: string, rawOpts: Partial<ConvertRequestOptions>): ServerJobSnapshot {
  const clip = SAMPLE_CLIPS.find((c) => c.id === sampleId);
  if (!clip) {
    throw new UrlValidationError('Unknown studio reference clip.', 404);
  }
  const opts = normalizeConvertOptions({ ...rawOpts });
  const job = createJobRecord('sample', `Reference clip · ${clip.sourceFormat}`, clip.title, {
    ...opts,
    title: opts.title || clip.title,
    artist: opts.artist || clip.artist,
    album: opts.album || clip.album,
  });
  job.durationSec = clip.durationSec;
  job.phase = 'converting';
  job.progressPct = 6;

  void (async () => {
    try {
      const samplePath = await ensureSampleAudioFile(sampleId);
      job.inputPath = samplePath;
      job.cleanupInput = false;
      await executeConversionJob(job, {
        ...opts,
        title: opts.title || clip.title,
        artist: opts.artist || clip.artist,
        album: opts.album || clip.album,
      });
    } catch (err) {
      if (job.phase === 'cancelled') return;
      job.phase = 'error';
      job.error = err instanceof Error ? err.message : 'Sample conversion failed.';
      emitJob(job);
    }
  })();

  return toPublicSnapshot(job);
}

export function startUploadedFileConversionJob(
  tempInputPath: string,
  originalFilename: string,
  rawOpts: Partial<ConvertRequestOptions>,
  sourceKind: 'file' | 'recording' = 'file',
): ServerJobSnapshot {
  const opts = normalizeConvertOptions(rawOpts);
  const titleFromFile =
    path.basename(originalFilename).replace(/\.[^.]{1,8}$/, '') ||
    (sourceKind === 'recording' ? 'Recorded audio' : 'Uploaded audio');
  const job = createJobRecord(sourceKind, originalFilename, titleFromFile, opts);
  job.platform = sourceKind === 'recording' ? 'Browser Recorder' : null;
  job.inputPath = tempInputPath;
  job.cleanupInput = true;
  job.phase = 'converting';
  job.progressPct = 8;

  void (async () => {
    try {
      await executeConversionJob(job, opts);
    } catch (err) {
      if (job.phase === 'cancelled') return;
      job.phase = 'error';
      job.error = err instanceof Error ? err.message : 'File conversion failed.';
      emitJob(job);
    } finally {
      fs.rm(tempInputPath, { force: true }, () => {});
    }
  })();

  return toPublicSnapshot(job);
}

export function createTempUploadPath(): string {
  return resolveConfinedPath(UPLOADS_DIR, `upload-${crypto.randomUUID()}.bin`);
}

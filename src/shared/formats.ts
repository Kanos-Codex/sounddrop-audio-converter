export type AudioFormatId = 'mp3' | 'wav' | 'flac' | 'm4a' | 'alac' | 'ogg' | 'opus';

export interface QualityPreset {
  id: string;
  label: string;
  description: string;
  bitrateKbps?: number;
  vbrQuality?: number;
  compressionLevel?: number;
}

export interface AudioFormatSpec {
  id: AudioFormatId;
  name: string;
  shortLabel: string;
  extension: string;
  mimeType: string;
  ffmpegCodec: string;
  containerFormat?: string;
  lossless: boolean;
  summary: string;
  bestFor: string;
  typicalSizePerMinMb: string;
  defaultQualityId: string;
  qualityPresets: QualityPreset[];
  supportsMetadata: boolean;
  supportedSampleRates: number[];
}

export const AUDIO_FORMATS: AudioFormatSpec[] = [
  {
    id: 'mp3',
    name: 'MP3 (MPEG Layer-3)',
    shortLabel: 'MP3',
    extension: 'mp3',
    mimeType: 'audio/mpeg',
    ffmpegCodec: 'libmp3lame',
    lossless: false,
    summary: 'Universal playback across phones, cars, browsers, and DJ gear.',
    bestFor: 'Everyday listening & sharing',
    typicalSizePerMinMb: '1.4–2.4 MB/min',
    defaultQualityId: '320',
    supportsMetadata: true,
    supportedSampleRates: [48000, 44100, 32000, 22050],
    qualityPresets: [
      { id: '320', label: '320 kbps CBR', description: 'Highest MP3 fidelity', bitrateKbps: 320 },
      { id: 'v0', label: 'VBR V0 (~245 kbps)', description: 'Transparent variable bitrate', vbrQuality: 0 },
      { id: '256', label: '256 kbps CBR', description: 'High quality stereo', bitrateKbps: 256 },
      { id: '192', label: '192 kbps CBR', description: 'Balanced music & size', bitrateKbps: 192 },
      { id: '128', label: '128 kbps CBR', description: 'Compact voice & podcasts', bitrateKbps: 128 },
    ],
  },
  {
    id: 'wav',
    name: 'WAV (Uncompressed PCM)',
    shortLabel: 'WAV',
    extension: 'wav',
    mimeType: 'audio/wav',
    ffmpegCodec: 'pcm_s16le',
    lossless: true,
    summary: 'Bit-for-bit linear PCM audio with zero compression artifacts.',
    bestFor: 'Editing, DAW import & mastering',
    typicalSizePerMinMb: '10.6 MB/min',
    defaultQualityId: 'pcm16',
    supportsMetadata: true,
    supportedSampleRates: [48000, 44100, 32000, 22050],
    qualityPresets: [
      { id: 'pcm16', label: '16-bit PCM (CD)', description: 'Standard studio WAV', compressionLevel: 0 },
    ],
  },
  {
    id: 'flac',
    name: 'FLAC (Free Lossless)',
    shortLabel: 'FLAC',
    extension: 'flac',
    mimeType: 'audio/flac',
    ffmpegCodec: 'flac',
    lossless: true,
    summary: 'Lossless archival audio roughly half the size of raw WAV.',
    bestFor: 'Archiving & hi-fi libraries',
    typicalSizePerMinMb: '5.2–7.0 MB/min',
    defaultQualityId: 'level5',
    supportsMetadata: true,
    supportedSampleRates: [48000, 44100, 32000, 22050],
    qualityPresets: [
      { id: 'level0', label: 'Level 0 (Fastest)', description: 'Instant encoding, larger file', compressionLevel: 0 },
      { id: 'level5', label: 'Level 5 (Balanced)', description: 'Best speed-to-size ratio', compressionLevel: 5 },
      { id: 'level8', label: 'Level 8 (Smallest)', description: 'Maximum lossless compression', compressionLevel: 8 },
    ],
  },
  {
    id: 'm4a',
    name: 'M4A / AAC',
    shortLabel: 'M4A (AAC)',
    extension: 'm4a',
    mimeType: 'audio/mp4',
    ffmpegCodec: 'aac',
    containerFormat: 'ipod',
    lossless: false,
    summary: 'Modern lossy codec favored by Apple devices, browsers, and streaming.',
    bestFor: 'Mobile libraries & podcasts',
    typicalSizePerMinMb: '1.0–1.9 MB/min',
    defaultQualityId: '256',
    supportsMetadata: true,
    supportedSampleRates: [48000, 44100, 32000, 22050],
    qualityPresets: [
      { id: '256', label: '256 kbps AAC', description: 'Mastering-grade streaming', bitrateKbps: 256 },
      { id: '192', label: '192 kbps AAC', description: 'High clarity stereo', bitrateKbps: 192 },
      { id: '128', label: '128 kbps AAC', description: 'Compact mobile audio', bitrateKbps: 128 },
    ],
  },
  {
    id: 'alac',
    name: 'ALAC (Apple Lossless)',
    shortLabel: 'ALAC',
    extension: 'm4a',
    mimeType: 'audio/mp4',
    ffmpegCodec: 'alac',
    containerFormat: 'ipod',
    lossless: true,
    summary: 'Lossless compression with native macOS, iOS, and Music app support.',
    bestFor: 'Apple ecosystem hi-fi',
    typicalSizePerMinMb: '5.5–7.2 MB/min',
    defaultQualityId: 'lossless',
    supportsMetadata: true,
    supportedSampleRates: [48000, 44100, 32000, 22050],
    qualityPresets: [
      { id: 'lossless', label: 'Lossless (ALAC)', description: 'Native Apple lossless', compressionLevel: 0 },
    ],
  },
  {
    id: 'ogg',
    name: 'OGG Vorbis',
    shortLabel: 'OGG',
    extension: 'ogg',
    mimeType: 'audio/ogg',
    ffmpegCodec: 'libvorbis',
    lossless: false,
    summary: 'Open, royalty-free format popular in web apps and game engines.',
    bestFor: 'Games & open web audio',
    typicalSizePerMinMb: '0.9–1.9 MB/min',
    defaultQualityId: 'q7',
    supportsMetadata: true,
    supportedSampleRates: [48000, 44100, 32000, 22050],
    qualityPresets: [
      { id: 'q9', label: 'Q9 (~320 kbps)', description: 'Peak Vorbis transparency', vbrQuality: 9 },
      { id: 'q7', label: 'Q7 (~224 kbps)', description: 'Rich music balance', vbrQuality: 7 },
      { id: 'q5', label: 'Q5 (~160 kbps)', description: 'Lightweight web audio', vbrQuality: 5 },
      { id: 'q3', label: 'Q3 (~112 kbps)', description: 'Compact SFX & voice', vbrQuality: 3 },
    ],
  },
  {
    id: 'opus',
    name: 'Opus',
    shortLabel: 'OPUS',
    extension: 'opus',
    mimeType: 'audio/ogg',
    ffmpegCodec: 'libopus',
    lossless: false,
    summary: 'Ultra-efficient modern codec delivering crisp sound at low bitrates.',
    bestFor: 'Voice notes & low-bandwidth streams',
    typicalSizePerMinMb: '0.5–1.2 MB/min',
    defaultQualityId: '128',
    supportsMetadata: true,
    supportedSampleRates: [48000],
    qualityPresets: [
      { id: '192', label: '192 kbps Opus', description: 'Reference music quality', bitrateKbps: 192 },
      { id: '128', label: '128 kbps Opus', description: 'Transparent stereo', bitrateKbps: 128 },
      { id: '96', label: '96 kbps Opus', description: 'Compact crisp music', bitrateKbps: 96 },
      { id: '64', label: '64 kbps Opus', description: 'Ultra-small voice & talks', bitrateKbps: 64 },
    ],
  },
];

export const FORMAT_BY_ID: Record<AudioFormatId, AudioFormatSpec> = AUDIO_FORMATS.reduce(
  (acc, spec) => {
    acc[spec.id] = spec;
    return acc;
  },
  {} as Record<AudioFormatId, AudioFormatSpec>,
);

export const SAMPLE_RATE_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'Keep original' },
  { value: 48000, label: '48,000 Hz (Video / Studio)' },
  { value: 44100, label: '44,100 Hz (CD Standard)' },
  { value: 32000, label: '32,000 Hz (Broadcast)' },
  { value: 22050, label: '22,050 Hz (Speech / Small)' },
];

export const CHANNEL_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'Keep original' },
  { value: 2, label: 'Stereo (2 ch)' },
  { value: 1, label: 'Mono (1 ch)' },
];

export interface ConversionOptions {
  format: AudioFormatId;
  qualityId: string;
  sampleRate: number | null;
  channels: number | null;
  normalize: boolean;
  trimStart: string;
  trimEnd: string;
  title: string;
  artist: string;
  album: string;
}

export const DEFAULT_CONVERSION_OPTIONS: ConversionOptions = {
  format: 'mp3',
  qualityId: '320',
  sampleRate: null,
  channels: null,
  normalize: false,
  trimStart: '',
  trimEnd: '',
  title: '',
  artist: '',
  album: '',
};

export interface SampleClip {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  bpm: number;
  description: string;
  sourceFormat: string;
}

export const SAMPLE_CLIPS: SampleClip[] = [
  {
    id: 'rhodes-warmth',
    title: 'Warm Rhodes Loop',
    artist: 'Sounddrop Studio',
    album: 'Reference Tapes',
    durationSec: 12,
    bpm: 92,
    description: 'Stereo harmonic chord progression for testing MP3, AAC, and FLAC transparency.',
    sourceFormat: 'WAV · 44.1 kHz',
  },
  {
    id: 'analog-pulse',
    title: 'Analog Pulse Beat',
    artist: 'Sounddrop Studio',
    album: 'Reference Tapes',
    durationSec: 10,
    bpm: 118,
    description: 'Punchy percussive synth groove for checking transient clarity and loudness normalization.',
    sourceFormat: 'WAV · 48 kHz',
  },
  {
    id: 'tape-horizon',
    title: 'Tape Horizon Pad',
    artist: 'Sounddrop Studio',
    album: 'Reference Tapes',
    durationSec: 15,
    bpm: 74,
    description: 'Wide stereo ambient drone ideal for comparing lossless vs compressed file sizes.',
    sourceFormat: 'WAV · 44.1 kHz',
  },
  {
    id: 'plucked-arp',
    title: 'Midnight Arpeggio',
    artist: 'Sounddrop Studio',
    album: 'Reference Tapes',
    durationSec: 12,
    bpm: 126,
    description: 'Crisp melodic synth sequence suited for trimming and Opus/Vorbis streaming tests.',
    sourceFormat: 'WAV · 48 kHz',
  },
];

export function isValidFormatId(value: unknown): value is AudioFormatId {
  return typeof value === 'string' && value in FORMAT_BY_ID;
}

export function resolveQualityPreset(formatId: AudioFormatId, qualityId?: string): QualityPreset {
  const spec = FORMAT_BY_ID[formatId];
  const match = spec.qualityPresets.find((q) => q.id === qualityId);
  return match ?? spec.qualityPresets.find((q) => q.id === spec.defaultQualityId) ?? spec.qualityPresets[0];
}

/**
 * Parse a trim timestamp ("90", "90.5", "01:30", or "01:02:03") into seconds.
 * Returns null if blank, or NaN if invalid syntax.
 */
export function parseTimecode(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number.parseFloat(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : Number.NaN;
  }

  const parts = trimmed.split(':');
  if (parts.length < 2 || parts.length > 3) return Number.NaN;

  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!/^\d+(\.\d+)?$/.test(p)) return Number.NaN;
    const num = Number.parseFloat(p);
    if (i > 0 && num >= 60) return Number.NaN;
    total = total * 60 + num;
  }
  return Number.isFinite(total) && total >= 0 ? total : Number.NaN;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const rounded = Math.round(seconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatSpeed(durationSec: number | null | undefined, elapsedMs: number | null | undefined): string {
  if (!durationSec || !elapsedMs || durationSec <= 0 || elapsedMs <= 0) return '—';
  const ratio = durationSec / (elapsedMs / 1000);
  if (ratio >= 100) return `${Math.round(ratio)}× realtime`;
  if (ratio >= 10) return `${ratio.toFixed(1)}× realtime`;
  return `${ratio.toFixed(2)}× realtime`;
}

export function formatElapsed(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function computeCompressionNote(sourceBytes?: number | null, outputBytes?: number | null): string | null {
  if (!sourceBytes || !outputBytes || sourceBytes <= 0 || outputBytes <= 0) return null;
  const pct = ((outputBytes - sourceBytes) / sourceBytes) * 100;
  if (Math.abs(pct) < 1) return 'Same size';
  if (pct < 0) return `${Math.abs(pct).toFixed(0)}% smaller`;
  return `${pct.toFixed(0)}% larger`;
}

/**
 * Parse multiple online links from a pasted multi-line/comma/space-separated textarea.
 * Preserves order and removes exact duplicates.
 */
export function parseBatchLinks(raw: string): { links: string[]; invalidLines: string[] } {
  const tokens = raw
    .split(/[\r\n]+/)
    .flatMap((line) => line.split(','))
    .map((token) => token.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const links: string[] = [];
  const invalidLines: string[] = [];

  for (const token of tokens) {
    if (seen.has(token)) continue;
    seen.add(token);

    if (/^https?:\/\/\S+$/i.test(token)) {
      try {
        const parsed = new URL(token);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          links.push(parsed.toString());
          continue;
        }
      } catch {
        // fall through to invalid
      }
    }
    invalidLines.push(token);
  }

  return { links, invalidLines };
}

export function extractLabelFromUrl(urlString: string): string {
  try {
    const parsed = new URL(urlString);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] ?? parsed.hostname;
    const decoded = decodeURIComponent(last).replace(/\.[a-z0-9]{2,5}$/i, '');
    const clean = decoded.replace(/[-_]+/g, ' ').trim();
    return clean || parsed.hostname;
  } catch {
    return urlString.slice(0, 64);
  }
}

export function sanitizeBaseFilename(raw: string, fallback = 'sounddrop-audio'): string {
  const stripped = raw
    .replace(/\.[^.]{1,8}$/, '')
    .replace(/[^a-zA-Z0-9\s\-_().]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return stripped || fallback;
}

import type { AudioFormatId, ConversionOptions } from '../shared/formats';

export type SourceKind = 'url' | 'sample' | 'file' | 'recording';

export type MediaAvailability = 'full' | 'preview' | 'metadata_only';

export type JobPhase =
  | 'queued'
  | 'paused'
  | 'probing'
  | 'downloading'
  | 'converting'
  | 'metadata_only'
  | 'done'
  | 'error'
  | 'cancelled';

export interface DiscoveredTrack {
  url: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  durationLabel?: string;
  availability?: MediaAvailability;
  sourceNote: string;
}

export interface InspectLinkResponse {
  status: 'direct' | 'preview' | 'multi' | 'metadata_only';
  url: string;
  title: string;
  artist: string | null;
  album: string | null;
  platform: string | null;
  artworkUrl: string | null;
  sourceNote: string | null;
  message: string | null;
  candidates: DiscoveredTrack[];
}

export interface ProbeMetadata {
  title: string;
  sourceLabel: string;
  sourceKind: SourceKind;
  durationSec: number | null;
  sampleRate: number | null;
  channels: number | null;
  sourceCodec: string | null;
  sourceBitrateKbps: number | null;
  sizeBytes: number | null;
  formatName: string | null;
  artworkUrl?: string | null;
  artist?: string | null;
  album?: string | null;
  platform?: string | null;
  availability?: MediaAvailability;
}

export interface ServerJobSnapshot {
  id: string;
  phase: 'queued' | 'downloading' | 'converting' | 'done' | 'error' | 'cancelled';
  progressPct: number;
  title: string;
  artist?: string | null;
  album?: string | null;
  platform?: string | null;
  artworkUrl?: string | null;
  availability?: MediaAvailability;
  outputFilename: string;
  format: AudioFormatId;
  qualityId: string;
  qualityLabel: string;
  sourceLabel: string;
  sourceKind: SourceKind;
  downloadedBytes: number;
  totalBytes: number | null;
  sourceSizeBytes: number | null;
  outputSizeBytes: number | null;
  durationSec: number | null;
  sampleRate: number | null;
  channels: number | null;
  elapsedMs: number | null;
  realtimeSpeed: number | null;
  error: string | null;
  downloadUrl: string | null;
  streamUrl: string | null;
  createdAt: number;
  completedAt: number | null;
}

export interface QueueItem {
  localId: string;
  serverJobId: string | null;
  sourceKind: SourceKind;
  sourceUrl?: string;
  externalUrl?: string;
  sampleId?: string;
  file?: File;
  title: string;
  artist?: string | null;
  album?: string | null;
  platform?: string | null;
  artworkUrl?: string | null;
  availability?: MediaAvailability;
  statusNote?: string | null;
  sourceLabel: string;
  sourceSizeBytes: number | null;
  durationSec: number | null;
  sampleRate: number | null;
  channels: number | null;
  options: ConversionOptions;
  phase: JobPhase;
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number | null;
  outputFilename: string | null;
  outputSizeBytes: number | null;
  elapsedMs: number | null;
  realtimeSpeed: number | null;
  error: string | null;
  downloadUrl: string | null;
  streamUrl: string | null;
  createdAt: number;
  completedAt: number | null;
}

export interface HistoryRecord {
  id: string;
  title: string;
  artist?: string | null;
  platform?: string | null;
  artworkUrl?: string | null;
  availability?: MediaAvailability;
  sourceKind: SourceKind;
  sourceUrl?: string;
  sampleId?: string;
  sourceLabel: string;
  format: AudioFormatId;
  qualityLabel: string;
  outputFilename: string;
  sourceSizeBytes: number | null;
  outputSizeBytes: number | null;
  durationSec: number | null;
  sampleRate: number | null;
  channels: number | null;
  elapsedMs: number | null;
  realtimeSpeed: number | null;
  completedAt: number;
  downloadUrl: string | null;
  streamUrl: string | null;
}

export type AppView = 'converter' | 'formats' | 'history';
export type ComposerMode = 'links' | 'record' | 'files';

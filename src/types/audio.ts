import type { AudioFormatId, ConversionOptions } from '../shared/formats';

export type SourceKind = 'url' | 'sample' | 'file';

export type JobPhase =
  | 'queued'
  | 'paused'
  | 'probing'
  | 'downloading'
  | 'converting'
  | 'done'
  | 'error'
  | 'cancelled';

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
}

export interface ServerJobSnapshot {
  id: string;
  phase: 'queued' | 'downloading' | 'converting' | 'done' | 'error' | 'cancelled';
  progressPct: number;
  title: string;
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
  sampleId?: string;
  file?: File;
  title: string;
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

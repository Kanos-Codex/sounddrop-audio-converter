import test from 'node:test';
import assert from 'node:assert/strict';
import { filterHistoryRecords, isValidHistoryRecord, prependHistoryRecord } from './history';
import type { HistoryRecord } from '../types/audio';

const sampleRecords: HistoryRecord[] = [
  {
    id: '1',
    title: 'Warm Rhodes Loop',
    sourceKind: 'sample',
    sampleId: 'rhodes-warmth',
    sourceLabel: 'Reference clip',
    format: 'mp3',
    qualityLabel: '320 kbps CBR',
    outputFilename: 'Warm Rhodes Loop.mp3',
    sourceSizeBytes: 2116800,
    outputSizeBytes: 482000,
    durationSec: 12,
    sampleRate: 44100,
    channels: 2,
    elapsedMs: 240,
    realtimeSpeed: 50,
    completedAt: 1000,
    downloadUrl: '/api/jobs/1/download',
    streamUrl: '/api/jobs/1/stream',
  },
  {
    id: '2',
    title: 'Analog Pulse Beat',
    sourceKind: 'url',
    sourceUrl: 'https://cdn.example.org/analog.wav',
    sourceLabel: 'https://cdn.example.org/analog.wav',
    format: 'flac',
    qualityLabel: 'Level 5 (Balanced)',
    outputFilename: 'Analog Pulse Beat.flac',
    sourceSizeBytes: 1920000,
    outputSizeBytes: 1050000,
    durationSec: 10,
    sampleRate: 48000,
    channels: 2,
    elapsedMs: 180,
    realtimeSpeed: 55.5,
    completedAt: 2000,
    downloadUrl: '/api/jobs/2/download',
    streamUrl: '/api/jobs/2/stream',
  },
];

test('isValidHistoryRecord validates stored entries strictly', () => {
  assert.equal(isValidHistoryRecord(sampleRecords[0]), true);
  assert.equal(isValidHistoryRecord({ id: 'bad', format: 'exe' }), false);
  assert.equal(isValidHistoryRecord(null), false);
});

test('prependHistoryRecord deduplicates by id and places newest first', () => {
  const updated = prependHistoryRecord(sampleRecords, { ...sampleRecords[0], completedAt: 3000 });
  assert.equal(updated.length, 2);
  assert.equal(updated[0].id, '1');
  assert.equal(updated[0].completedAt, 3000);
});

test('filterHistoryRecords filters by format and search query', () => {
  assert.equal(filterHistoryRecords(sampleRecords, 'all', '').length, 2);
  assert.equal(filterHistoryRecords(sampleRecords, 'flac', '').length, 1);
  assert.equal(filterHistoryRecords(sampleRecords, 'all', 'rhodes').length, 1);
  assert.equal(filterHistoryRecords(sampleRecords, 'mp3', 'analog').length, 0);
});

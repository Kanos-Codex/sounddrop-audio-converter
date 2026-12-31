import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_FORMATS,
  computeCompressionNote,
  extractLabelFromUrl,
  formatBytes,
  formatDuration,
  formatSpeed,
  isValidFormatId,
  parseBatchLinks,
  parseTimecode,
  resolveQualityPreset,
  sanitizeBaseFilename,
} from './formats';

test('audio format catalog exposes MP3, WAV, FLAC, M4A, ALAC, OGG, and Opus', () => {
  const ids = AUDIO_FORMATS.map((f) => f.id);
  assert.deepEqual(ids, ['mp3', 'wav', 'flac', 'm4a', 'alac', 'ogg', 'opus']);
  assert.equal(isValidFormatId('mp3'), true);
  assert.equal(isValidFormatId('flac'), true);
  assert.equal(isValidFormatId('avi'), false);
});

test('resolveQualityPreset falls back to format default when preset mismatches', () => {
  const mp3Default = resolveQualityPreset('mp3', 'nonexistent');
  assert.equal(mp3Default.id, '320');
  const flacLevel8 = resolveQualityPreset('flac', 'level8');
  assert.equal(flacLevel8.compressionLevel, 8);
});

test('parseBatchLinks parses multi-line and comma-separated URLs while deduplicating', () => {
  const input = [
    'https://example.com/track-one.mp3',
    'https://example.com/track-two.wav, https://example.com/track-one.mp3',
    'not-a-valid-link',
    'https://cdn.example.org/mix/final.flac',
  ].join('\n');

  const result = parseBatchLinks(input);
  assert.deepEqual(result.links, [
    'https://example.com/track-one.mp3',
    'https://example.com/track-two.wav',
    'https://cdn.example.org/mix/final.flac',
  ]);
  assert.deepEqual(result.invalidLines, ['not-a-valid-link']);
});

test('parseTimecode parses seconds, MM:SS, HH:MM:SS, and rejects invalid input', () => {
  assert.equal(parseTimecode(''), null);
  assert.equal(parseTimecode('45'), 45);
  assert.equal(parseTimecode('01:30'), 90);
  assert.equal(parseTimecode('1:02:03'), 3723);
  assert.equal(Number.isNaN(parseTimecode('01:99')), true);
  assert.equal(Number.isNaN(parseTimecode('abc')), true);
});

test('formatting helpers render crisp tabular values', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(75.4), '01:15');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MB');
  assert.equal(formatSpeed(12, 250), '48.0× realtime');
  assert.equal(computeCompressionNote(1000, 400), '60% smaller');
  assert.equal(computeCompressionNote(1000, 1250), '25% larger');
});

test('extractLabelFromUrl and sanitizeBaseFilename clean track names safely', () => {
  assert.equal(extractLabelFromUrl('https://cdn.example.com/audio/my_summer-song.wav'), 'my summer song');
  assert.equal(sanitizeBaseFilename('My Track: Draft/1?.mp3'), 'My Track Draft1');
  assert.equal(sanitizeBaseFilename('***'), 'sounddrop-audio');
});

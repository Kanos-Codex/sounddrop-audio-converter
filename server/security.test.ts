import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  UrlValidationError,
  checkStreamingPlatformHost,
  isBlockedIp,
  isPrivateOrReservedIPv4,
  isPrivateOrReservedIPv6,
  parseAndValidateUrlSyntax,
  resolveConfinedPath,
  sanitizeDownloadFilename,
} from './security';

test('blocks private, loopback, link-local, and metadata IPv4 addresses', () => {
  assert.equal(isPrivateOrReservedIPv4('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIPv4('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIPv4('172.16.10.1'), true);
  assert.equal(isPrivateOrReservedIPv4('192.168.1.25'), true);
  assert.equal(isPrivateOrReservedIPv4('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIPv4('100.64.0.1'), true);
  assert.equal(isPrivateOrReservedIPv4('0.0.0.0'), true);
  assert.equal(isPrivateOrReservedIPv4('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIPv4('1.1.1.1'), false);
});

test('blocks loopback, unique local, link-local, and mapped-private IPv6 addresses', () => {
  assert.equal(isPrivateOrReservedIPv6('::1'), true);
  assert.equal(isPrivateOrReservedIPv6('fc00::1'), true);
  assert.equal(isPrivateOrReservedIPv6('fd12:3456::1'), true);
  assert.equal(isPrivateOrReservedIPv6('fe80::1'), true);
  assert.equal(isPrivateOrReservedIPv6('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIPv6('::ffff:7f00:1'), true);
  assert.equal(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946'), false);
});

test('parseAndValidateUrlSyntax rejects unsafe schemes, credentials, localhost, and streaming pages', () => {
  assert.throws(() => parseAndValidateUrlSyntax(''), UrlValidationError);
  assert.throws(() => parseAndValidateUrlSyntax('file:///etc/passwd'), UrlValidationError);
  assert.throws(() => parseAndValidateUrlSyntax('https://user:pass@example.com/a.mp3'), UrlValidationError);
  assert.throws(() => parseAndValidateUrlSyntax('http://localhost:3000/test.mp3'), UrlValidationError);
  assert.throws(() => parseAndValidateUrlSyntax('http://127.0.0.1/test.mp3'), UrlValidationError);
  assert.throws(() => parseAndValidateUrlSyntax('http://169.254.169.254/latest/meta-data'), UrlValidationError);
  assert.throws(() => parseAndValidateUrlSyntax('https://www.youtube.com/watch?v=abc123'), /YouTube/);
  assert.throws(() => parseAndValidateUrlSyntax('https://open.spotify.com/track/123'), /Spotify/);

  assert.equal(checkStreamingPlatformHost('www.soundcloud.com'), 'SoundCloud');
  assert.equal(checkStreamingPlatformHost('cdn.example.org'), null);

  const ok = parseAndValidateUrlSyntax('https://cdn.example.org/music/demo.mp3');
  assert.equal(ok.hostname, 'cdn.example.org');
});

test('resolveConfinedPath strips traversal segments and keeps paths strictly inside baseDir', () => {
  const base = path.resolve('/tmp/sounddrop-test');
  const resolved = resolveConfinedPath(base, '../../etc/passwd');
  assert.equal(resolved, path.join(base, 'passwd'));
  assert.equal(resolved.startsWith(base + path.sep), true);
});

test('sanitizeDownloadFilename enforces safe extension and strips header injection chars', () => {
  assert.equal(sanitizeDownloadFilename('Track "One"\r\nX-Inject: 1.wav', 'mp3'), 'Track OneX-Inject 1.mp3');
  assert.equal(sanitizeDownloadFilename('Warm Rhodes Loop', 'flac'), 'Warm Rhodes Loop.flac');
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { formatSpawnBinaryError, resolveFfmpegBinary, resolveFfprobeBinary } from './ffmpeg.ts';

test('resolveFfmpegBinary and resolveFfprobeBinary resolve runnable binaries without relying on PATH', () => {
  const ffmpeg = resolveFfmpegBinary();
  const ffprobe = resolveFfprobeBinary();

  assert.notEqual(ffmpeg, 'ffmpeg', 'Expected absolute resolved ffmpeg path from bundled binary');
  assert.notEqual(ffprobe, 'ffprobe', 'Expected absolute resolved ffprobe path from bundled binary');
  assert.equal(fs.existsSync(ffmpeg), true);
  assert.equal(fs.existsSync(ffprobe), true);

  const ffVer = execFileSync(ffmpeg, ['-version'], { encoding: 'utf8' });
  const fpVer = execFileSync(ffprobe, ['-version'], { encoding: 'utf8' });
  assert.match(ffVer, /ffmpeg version/i);
  assert.match(fpVer, /ffprobe version/i);
});

test('bundled ffmpeg synthesizes stereo audio with mod() expression, encodes MP3 with loudnorm, and ffprobe reads metadata', () => {
  const ffmpeg = resolveFfmpegBinary();
  const ffprobe = resolveFfprobeBinary();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sounddrop-fftest-'));
  try {
    const wav = path.join(tmpDir, 'ref.wav');
    const mp3 = path.join(tmpDir, 'out.mp3');
    const expr =
      'aevalsrc=0.18*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.5*t))+0.10*sin(2*PI*415.30*t)*exp(-mod(t\\,2)*0.9)|0.18*sin(2*PI*220.4*t)*(0.6+0.4*cos(2*PI*0.5*t))+0.10*sin(2*PI*415.8*t)*exp(-mod(t\\,2)*0.9):s=44100:d=2';

    execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', expr, '-t', '2', '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', wav]);
    execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', wav, '-vn', '-map', '0:a:0', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:a', 'libmp3lame', '-b:a', '192k', mp3]);

    const probeJson = JSON.parse(
      execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-select_streams', 'a:0', mp3], {
        encoding: 'utf8',
      }),
    ) as { streams: Array<{ codec_name: string; channels: number }> };

    assert.equal(probeJson.streams[0]?.codec_name, 'mp3');
    assert.equal(probeJson.streams[0]?.channels, 2);
    assert.ok(fs.statSync(mp3).size > 10_000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('formatSpawnBinaryError turns ENOENT into an actionable message', () => {
  const enoent = Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' });
  const msg = formatSpawnBinaryError(enoent, 'ffmpeg');
  assert.match(msg, /audio engine \(ffmpeg\)/i);
  assert.doesNotMatch(msg, /ENOENT/);
});

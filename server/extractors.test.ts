import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAppleMusicId,
  extractBandcampStyleTracks,
  extractDeezerTrackId,
  extractMediaFromFeedXml,
  extractMediaFromHtml,
  getPlatformOEmbedUrl,
  sanitizeArtworkUrl,
} from './extractors';

test('extractMediaFromHtml finds audio, OpenGraph, JSON-LD, artwork, and direct links sorted by quality', () => {
  const html = `
    <html>
      <head>
        <title>Night Drive Session</title>
        <meta property="og:title" content="Night Drive Session" />
        <meta property="og:image" content="https://cdn.example.org/cover.jpg" />
        <meta name="author" content="Maya Lin" />
        <meta property="og:audio" content="/stream/preview.mp3" />
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"AudioObject","name":"Night Drive Master","contentUrl":"https://cdn.example.org/night-drive.flac"}
        </script>
      </head>
      <body>
        <audio controls><source src="/media/track.m4a" type="audio/mp4" /></audio>
        <a href="https://archive.example.org/files/track.wav">Download WAV</a>
        <a href="javascript:alert(1)">Bad link</a>
      </body>
    </html>
  `;

  const result = extractMediaFromHtml(html, 'https://music.example.org/sessions/night-drive');
  assert.equal(result.pageTitle, 'Night Drive Session');
  assert.equal(result.artist, 'Maya Lin');
  assert.equal(result.artworkUrl, 'https://cdn.example.org/cover.jpg');
  assert.equal(result.candidates.length, 4);
  assert.equal(result.candidates[0].url, 'https://cdn.example.org/night-drive.flac');
  assert.equal(result.candidates.some((c) => c.url.startsWith('javascript:')), false);
});

test('extractBandcampStyleTracks parses multi-track embedded JSON without executing scripts', () => {
  const tralbum = JSON.stringify({
    artist: 'Signal Echo',
    current: { title: 'Analog Tape EP' },
    trackinfo: [
      { title: '01 Warm Start', duration: 142.4, file: { 'mp3-128': 'https://t4.example.com/track1.mp3' } },
      { title: '02 Neon Drift', duration: 198, file: { 'mp3-v0': 'https://t4.example.com/track2.mp3' } },
    ],
  }).replace(/"/g, '&quot;');

  const html = `<script data-tralbum="${tralbum}"></script>`;
  const tracks = extractBandcampStyleTracks(html, 'https://signalecho.example.com/album/analog', 'https://cdn.example.com/art.jpg');
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].title, '01 Warm Start');
  assert.equal(tracks[0].artist, 'Signal Echo');
  assert.equal(tracks[0].album, 'Analog Tape EP');
  assert.equal(tracks[0].durationLabel, '02:22');
  assert.equal(tracks[1].url, 'https://t4.example.com/track2.mp3');
});

test('extractMediaFromFeedXml parses multiple RSS podcast episodes with artwork and durations', () => {
  const xml = `
    <rss version="2.0"><channel>
      <title>Sound Engineering Weekly</title>
      <itunes:image href="https://podcasts.example.org/show.jpg" />
      <item>
        <title>Episode 12: Tape Saturation</title>
        <author>Alex Rivera</author>
        <itunes:duration>42:15</itunes:duration>
        <enclosure url="https://podcasts.example.org/ep12.mp3?token=1&amp;ref=rss" type="audio/mpeg" />
      </item>
      <item>
        <title>Episode 11: Room Acoustics</title>
        <itunes:duration>38:04</itunes:duration>
        <enclosure url="https://podcasts.example.org/ep11.mp3" type="audio/mpeg" />
      </item>
    </channel></rss>
  `;

  const result = extractMediaFromFeedXml(xml, 'https://podcasts.example.org/feed.xml');
  assert.equal(result.pageTitle, 'Sound Engineering Weekly');
  assert.equal(result.artworkUrl, 'https://podcasts.example.org/show.jpg');
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates[0].url, 'https://podcasts.example.org/ep12.mp3?token=1&ref=rss');
  assert.equal(result.candidates[0].durationLabel, '42:15');
  assert.equal(result.candidates[1].title, 'Episode 11: Room Acoustics');
});

test('extractAppleMusicId, extractDeezerTrackId, and sanitizeArtworkUrl validate IDs and schemes', () => {
  assert.equal(
    extractAppleMusicId(new URL('https://music.apple.com/us/album/example/1440857781?i=1440857792')),
    '1440857792',
  );
  assert.equal(extractDeezerTrackId(new URL('https://www.deezer.com/us/track/3135556')), '3135556');
  assert.equal(extractDeezerTrackId(new URL('https://example.com/track/3135556')), null);

  assert.equal(sanitizeArtworkUrl('https://cdn.example.org/art.jpg'), 'https://cdn.example.org/art.jpg');
  assert.equal(sanitizeArtworkUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeArtworkUrl('data:image/svg+xml;base64,AAAA'), null);
});

test('getPlatformOEmbedUrl returns official public endpoints for YouTube, Spotify, and SoundCloud', () => {
  const yt = getPlatformOEmbedUrl(new URL('https://www.youtube.com/watch?v=abc123'));
  assert.equal(yt?.platform, 'YouTube');
  assert.match(yt?.oembedUrl ?? '', /youtube\.com\/oembed/);

  const sp = getPlatformOEmbedUrl(new URL('https://open.spotify.com/track/123'));
  assert.equal(sp?.platform, 'Spotify');
  assert.match(sp?.oembedUrl ?? '', /open\.spotify\.com\/oembed/);

  const sc = getPlatformOEmbedUrl(new URL('https://soundcloud.com/artist/track'));
  assert.equal(sc?.platform, 'SoundCloud');
  assert.match(sc?.oembedUrl ?? '', /soundcloud\.com\/oembed/);
});

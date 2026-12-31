export type ExampleLinkCategory = 'direct' | 'rss' | 'preview' | 'metadata';

export interface ExampleLink {
  id: string;
  title: string;
  platform: string;
  kindLabel: string;
  category: ExampleLinkCategory;
  url: string;
}

/**
 * Curated pool of live, publicly accessible links covering direct audio files,
 * podcast RSS feeds, official 30-second previews, and metadata-only streaming pages.
 */
export const EXAMPLE_LINK_POOL: ExampleLink[] = [
  {
    id: 'sh-song-1',
    title: 'SoundHelix Song 1',
    platform: 'SoundHelix',
    kindLabel: 'Direct MP3',
    category: 'direct',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
  },
  {
    id: 'sh-song-2',
    title: 'SoundHelix Song 2',
    platform: 'SoundHelix',
    kindLabel: 'Direct MP3',
    category: 'direct',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
  },
  {
    id: 'sh-song-3',
    title: 'SoundHelix Song 3',
    platform: 'SoundHelix',
    kindLabel: 'Direct MP3',
    category: 'direct',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3',
  },
  {
    id: 'sh-song-8',
    title: 'SoundHelix Song 8',
    platform: 'SoundHelix',
    kindLabel: 'Direct MP3',
    category: 'direct',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3',
  },
  {
    id: 'wiki-ogg',
    title: 'Example Audio Clip',
    platform: 'Wikimedia',
    kindLabel: 'Direct OGG',
    category: 'direct',
    url: 'https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg',
  },
  {
    id: 'rss-npr',
    title: 'NPR News Now',
    platform: 'NPR',
    kindLabel: 'Podcast RSS',
    category: 'rss',
    url: 'https://feeds.npr.org/500005/podcast.xml',
  },
  {
    id: 'rss-nasa',
    title: 'Houston We Have a Podcast',
    platform: 'NASA',
    kindLabel: 'Podcast RSS',
    category: 'rss',
    url: 'https://www.nasa.gov/rss/dyn/Houston-We-Have-a-Podcast.rss',
  },
  {
    id: 'rss-daily',
    title: 'The Daily',
    platform: 'NYTimes',
    kindLabel: 'Podcast RSS',
    category: 'rss',
    url: 'https://feeds.simplecast.com/54nAGcIl',
  },
  {
    id: 'apple-better-together',
    title: 'Better Together',
    platform: 'Apple Music',
    kindLabel: '30s Preview',
    category: 'preview',
    url: 'https://music.apple.com/us/album/better-together/1440857781?i=1440857786',
  },
  {
    id: 'deezer-hbfs',
    title: 'Harder, Better, Faster, Stronger',
    platform: 'Deezer',
    kindLabel: '30s Preview',
    category: 'preview',
    url: 'https://www.deezer.com/track/3135556',
  },
  {
    id: 'deezer-get-lucky',
    title: 'Get Lucky',
    platform: 'Deezer',
    kindLabel: '30s Preview',
    category: 'preview',
    url: 'https://www.deezer.com/track/67238735',
  },
  {
    id: 'deezer-without-me',
    title: 'Without Me',
    platform: 'Deezer',
    kindLabel: '30s Preview',
    category: 'preview',
    url: 'https://www.deezer.com/track/916424',
  },
  {
    id: 'yt-bbb',
    title: 'Big Buck Bunny 4K',
    platform: 'YouTube',
    kindLabel: 'Metadata card',
    category: 'metadata',
    url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  },
  {
    id: 'yt-costa-rica',
    title: 'Costa Rica in 4K',
    platform: 'YouTube',
    kindLabel: 'Metadata card',
    category: 'metadata',
    url: 'https://www.youtube.com/watch?v=LXb3EKWsInQ',
  },
  {
    id: 'sc-flickermood',
    title: 'Flickermood by Forss',
    platform: 'SoundCloud',
    kindLabel: 'Metadata card',
    category: 'metadata',
    url: 'https://soundcloud.com/forss/flickermood',
  },
];

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Pick a randomized set of example links balanced across link categories
 * (direct audio, podcast RSS, official 30s preview, streaming metadata).
 * Avoids repeating items from `previousIds` when alternatives exist.
 */
export function pickRandomExampleLinks(
  pool: ExampleLink[] = EXAMPLE_LINK_POOL,
  count = 4,
  rng: () => number = Math.random,
  previousIds: string[] = [],
): ExampleLink[] {
  if (pool.length <= count) {
    return shuffle(pool, rng);
  }

  const prevSet = new Set(previousIds);
  const categories: ExampleLinkCategory[] = ['direct', 'rss', 'preview', 'metadata'];
  const chosen: ExampleLink[] = [];
  const usedIds = new Set<string>();

  for (const cat of shuffle(categories, rng)) {
    if (chosen.length >= count) break;
    const candidates = pool.filter((item) => item.category === cat && !usedIds.has(item.id));
    const fresh = candidates.filter((item) => !prevSet.has(item.id));
    const pickFrom = fresh.length > 0 ? fresh : candidates;
    if (pickFrom.length > 0) {
      const picked = shuffle(pickFrom, rng)[0];
      chosen.push(picked);
      usedIds.add(picked.id);
    }
  }

  if (chosen.length < count) {
    const remaining = pool.filter((item) => !usedIds.has(item.id));
    const freshRemaining = remaining.filter((item) => !prevSet.has(item.id));
    const ordered = [...shuffle(freshRemaining, rng), ...shuffle(remaining.filter((r) => prevSet.has(r.id)), rng)];
    for (const item of ordered) {
      if (chosen.length >= count) break;
      chosen.push(item);
      usedIds.add(item.id);
    }
  }

  return shuffle(chosen, rng);
}

/**
 * Pick a random batch of directly convertible links (direct audio / 30s previews / RSS)
 * for multi-line batch testing.
 */
export function pickRandomBatchUrls(
  pool: ExampleLink[] = EXAMPLE_LINK_POOL,
  count = 3,
  rng: () => number = Math.random,
): string[] {
  const convertible = pool.filter((item) => item.category === 'direct' || item.category === 'preview');
  return shuffle(convertible, rng)
    .slice(0, count)
    .map((item) => item.url);
}

/**
 * Build a 2-line textarea placeholder from real example URLs.
 */
export function buildRandomPlaceholder(
  pool: ExampleLink[] = EXAMPLE_LINK_POOL,
  rng: () => number = Math.random,
): string {
  const direct = shuffle(pool.filter((i) => i.category === 'direct'), rng)[0];
  const rss = shuffle(pool.filter((i) => i.category === 'rss'), rng)[0];
  return [direct?.url, rss?.url].filter(Boolean).join('\n');
}

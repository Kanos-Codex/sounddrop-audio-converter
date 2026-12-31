import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXAMPLE_LINK_POOL,
  buildRandomPlaceholder,
  pickRandomBatchUrls,
  pickRandomExampleLinks,
} from './exampleLinks.ts';

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('pickRandomExampleLinks returns unique items balanced across all 4 categories', () => {
  const sample = pickRandomExampleLinks(EXAMPLE_LINK_POOL, 4, makeSeededRng(42));
  assert.equal(sample.length, 4);

  const ids = new Set(sample.map((i) => i.id));
  const categories = new Set(sample.map((i) => i.category));
  assert.equal(ids.size, 4);
  assert.equal(categories.size, 4);
});

test('pickRandomExampleLinks avoids repeating previousIds when fresh options exist', () => {
  const first = pickRandomExampleLinks(EXAMPLE_LINK_POOL, 4, makeSeededRng(7));
  const prevIds = first.map((i) => i.id);
  const second = pickRandomExampleLinks(EXAMPLE_LINK_POOL, 4, makeSeededRng(99), prevIds);

  assert.equal(second.length, 4);
  for (const item of second) {
    assert.equal(prevIds.includes(item.id), false, `Expected ${item.id} not to repeat immediately`);
  }
});

test('pickRandomBatchUrls and buildRandomPlaceholder return valid public https URLs', () => {
  const batch = pickRandomBatchUrls(EXAMPLE_LINK_POOL, 3, makeSeededRng(123));
  assert.equal(batch.length, 3);
  for (const url of batch) {
    assert.equal(new URL(url).protocol, 'https:');
  }

  const placeholder = buildRandomPlaceholder(EXAMPLE_LINK_POOL, makeSeededRng(55));
  const lines = placeholder.split('\n');
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.equal(new URL(line).protocol, 'https:');
  }
});

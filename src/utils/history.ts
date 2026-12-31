import type { AudioFormatId } from '../shared/formats';
import { DEFAULT_CONVERSION_OPTIONS, isValidFormatId, type ConversionOptions } from '../shared/formats';
import type { HistoryRecord } from '../types/audio';

const HISTORY_KEY = 'sounddrop_history_v1';
const PREFS_KEY = 'sounddrop_prefs_v1';
const MAX_HISTORY_ITEMS = 60;

export function loadHistory(): HistoryRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidHistoryRecord).slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function saveHistory(records: HistoryRecord[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(records.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // ignore storage quota errors
  }
}

export function isValidHistoryRecord(item: unknown): item is HistoryRecord {
  if (!item || typeof item !== 'object') return false;
  const rec = item as Partial<HistoryRecord>;
  return (
    typeof rec.id === 'string' &&
    typeof rec.title === 'string' &&
    typeof rec.outputFilename === 'string' &&
    isValidFormatId(rec.format) &&
    typeof rec.completedAt === 'number'
  );
}

export function prependHistoryRecord(records: HistoryRecord[], entry: HistoryRecord): HistoryRecord[] {
  const deduped = records.filter((r) => r.id !== entry.id);
  return [entry, ...deduped].slice(0, MAX_HISTORY_ITEMS);
}

export function filterHistoryRecords(
  records: HistoryRecord[],
  formatFilter: AudioFormatId | 'all',
  query: string,
): HistoryRecord[] {
  const needle = query.trim().toLowerCase();
  return records.filter((record) => {
    if (formatFilter !== 'all' && record.format !== formatFilter) return false;
    if (!needle) return true;
    return (
      record.title.toLowerCase().includes(needle) ||
      record.outputFilename.toLowerCase().includes(needle) ||
      record.sourceLabel.toLowerCase().includes(needle) ||
      record.format.toLowerCase().includes(needle)
    );
  });
}

export function loadPreferences(): ConversionOptions {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_CONVERSION_OPTIONS };
    const parsed = JSON.parse(raw) as Partial<ConversionOptions>;
    const format: AudioFormatId = isValidFormatId(parsed.format)
      ? parsed.format
      : DEFAULT_CONVERSION_OPTIONS.format;
    return {
      ...DEFAULT_CONVERSION_OPTIONS,
      ...parsed,
      format,
      sampleRate: typeof parsed.sampleRate === 'number' ? parsed.sampleRate : null,
      channels: parsed.channels === 1 || parsed.channels === 2 ? parsed.channels : null,
      normalize: Boolean(parsed.normalize),
      trimStart: typeof parsed.trimStart === 'string' ? parsed.trimStart : '',
      trimEnd: typeof parsed.trimEnd === 'string' ? parsed.trimEnd : '',
      title: '',
      artist: typeof parsed.artist === 'string' ? parsed.artist : '',
      album: typeof parsed.album === 'string' ? parsed.album : '',
    };
  } catch {
    return { ...DEFAULT_CONVERSION_OPTIONS };
  }
}

export function savePreferences(prefs: ConversionOptions): void {
  try {
    const toStore = {
      format: prefs.format,
      qualityId: prefs.qualityId,
      sampleRate: prefs.sampleRate,
      channels: prefs.channels,
      normalize: prefs.normalize,
      artist: prefs.artist,
      album: prefs.album,
    };
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(toStore));
  } catch {
    // ignore storage errors
  }
}

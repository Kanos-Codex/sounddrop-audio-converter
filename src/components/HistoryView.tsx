import { useMemo, useState } from 'react';
import { Download, Music2, Play, RotateCw, Search, Trash2 } from 'lucide-react';
import {
  AUDIO_FORMATS,
  FORMAT_BY_ID,
  formatBytes,
  formatDuration,
  formatElapsed,
  formatSpeed,
  type AudioFormatId,
} from '../shared/formats';
import { filterHistoryRecords } from '../utils/history';
import type { HistoryRecord } from '../types/audio';

function HistoryThumb({ artworkUrl, title }: { artworkUrl?: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  if (artworkUrl && !failed) {
    return (
      <img
        src={artworkUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-9 w-9 shrink-0 rounded border border-[#DDE1E6] object-cover"
      />
    );
  }
  const initial = title.trim().slice(0, 1).toUpperCase();
  return (
    <div
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[#DDE1E6] bg-[#F5F6F7] text-[#5A6472]"
      aria-hidden="true"
    >
      {initial ? (
        <span className="font-display text-[12px] font-semibold">{initial}</span>
      ) : (
        <Music2 className="h-3.5 w-3.5" />
      )}
    </div>
  );
}

interface HistoryViewProps {
  records: HistoryRecord[];
  onPlayRecord: (record: HistoryRecord) => void;
  onReconvertRecord: (record: HistoryRecord) => void;
  onDeleteRecord: (id: string) => void;
  onClearHistory: () => void;
  onGoToConverter: () => void;
}

export function HistoryView({
  records,
  onPlayRecord,
  onReconvertRecord,
  onDeleteRecord,
  onClearHistory,
  onGoToConverter,
}: HistoryViewProps) {
  const [formatFilter, setFormatFilter] = useState<AudioFormatId | 'all'>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () => filterHistoryRecords(records, formatFilter, query),
    [records, formatFilter, query],
  );

  const presentFormats = useMemo(() => {
    const set = new Set<AudioFormatId>(records.map((r) => r.format));
    return AUDIO_FORMATS.filter((f) => set.has(f.id));
  }, [records]);

  return (
    <section aria-labelledby="history-heading" className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1
            id="history-heading"
            className="font-display text-[24px] font-bold tracking-[-0.02em] text-[#14171C]"
          >
            Conversion history
          </h1>
          <p className="mt-1 text-[14px] text-[#4B5563]">
            Saved locally in your browser. Temporary server audio files stay downloadable for 20 minutes after conversion.
          </p>
        </div>

        {records.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-md border border-[#C7CDD6] bg-white px-3 text-[12px] font-medium text-[#4B5563] whitespace-nowrap hover:bg-[#FEECEC] hover:text-[#B42318] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear history</span>
          </button>
        )}
      </div>

      {/* Filter bar */}
      {records.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#EAECEF] p-1" role="group" aria-label="Filter history by format">
            <button
              type="button"
              onClick={() => setFormatFilter('all')}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                formatFilter === 'all' ? 'bg-white text-[#14171C] shadow-sm' : 'text-[#4B5563] hover:text-[#14171C]'
              }`}
            >
              All ({records.length})
            </button>
            {presentFormats.map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                onClick={() => setFormatFilter(fmt.id)}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  formatFilter === fmt.id ? 'bg-white text-[#14171C] shadow-sm' : 'text-[#4B5563] hover:text-[#14171C]'
                }`}
              >
                {fmt.shortLabel}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-[260px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#667080]" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tracks or formats…"
              aria-label="Search conversion history"
              className="h-9 w-full rounded-md border border-[#C7CDD6] bg-white pl-8.5 pr-3 text-[13px] text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
            />
          </div>
        </div>
      )}

      {/* List or Empty state */}
      {records.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-[#DDE1E6] bg-white px-6 py-14 text-center">
          <p className="font-display text-[15px] font-semibold text-[#14171C]">No completed conversions yet</p>
          <p className="mt-1 max-w-[400px] text-[13px] text-[#5A6472]">
            Completed downloads and file conversions appear here with their measured speeds and output sizes.
          </p>
          <button
            type="button"
            onClick={onGoToConverter}
            className="mt-4 rounded-md bg-[#C73A12] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#A82F0D] cursor-pointer"
          >
            Open Converter
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-[#DDE1E6] bg-white px-6 py-10 text-center text-[13px] text-[#5A6472]">
          No history entries match your current filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#DDE1E6] bg-white">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#DDE1E6] bg-[#FAFBFB] text-[12px] font-semibold text-[#4B5563]">
                <th className="px-5 py-3">Track</th>
                <th className="px-4 py-3">Format</th>
                <th className="px-4 py-3 text-right">Duration</th>
                <th className="px-4 py-3 text-right">Size</th>
                <th className="px-4 py-3 text-right">Speed</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF0F3] text-[13px]">
              {filtered.map((rec) => {
                const spec = FORMAT_BY_ID[rec.format];
                const isFresh = Date.now() - rec.completedAt < 19 * 60 * 1000;
                const canReconvert = rec.sourceKind === 'sample' || Boolean(rec.sourceUrl);
                return (
                  <tr key={rec.id} className="hover:bg-[#FAFBFB]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <HistoryThumb artworkUrl={rec.artworkUrl} title={rec.title} />
                        <div className="min-w-0">
                          <div className="font-medium text-[#14171C] truncate max-w-[260px]">{rec.title}</div>
                          <div className="truncate max-w-[300px] text-[12px] text-[#5A6472]">
                            {[
                              rec.artist,
                              rec.platform,
                              rec.availability === 'preview' ? 'Official 30s preview' : null,
                              rec.sourceKind === 'recording' ? 'Recording' : null,
                              new Date(rec.completedAt).toLocaleString(),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="font-medium text-[#14171C]">{spec.shortLabel}</span>
                      <span className="block font-mono text-[11px] text-[#5A6472]">{rec.qualityLabel}</span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-[12px] text-[#14171C] tabular-nums whitespace-nowrap">
                      {formatDuration(rec.durationSec)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-[12px] text-[#14171C] tabular-nums whitespace-nowrap">
                      {formatBytes(rec.outputSizeBytes)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-[12px] text-[#4B5563] tabular-nums whitespace-nowrap">
                      {formatElapsed(rec.elapsedMs)}
                      <span className="block text-[11px] text-[#667080]">
                        {formatSpeed(rec.durationSec, rec.elapsedMs)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {isFresh && rec.streamUrl && (
                          <button
                            type="button"
                            onClick={() => onPlayRecord(rec)}
                            aria-label={`Play '${rec.title}'`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#C7CDD6] bg-white text-[#14171C] hover:bg-[#F5F6F7] cursor-pointer"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isFresh && rec.downloadUrl && (
                          <a
                            href={rec.downloadUrl}
                            download={rec.outputFilename}
                            aria-label={`Download '${rec.title}'`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#14171C] hover:bg-[#F5F6F7]"
                          >
                            <Download className="h-3 w-3" aria-hidden="true" />
                            <span>Save</span>
                          </a>
                        )}
                        {canReconvert && (
                          <button
                            type="button"
                            onClick={() => onReconvertRecord(rec)}
                            aria-label={`Convert '${rec.title}' again`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#4B5563] hover:text-[#14171C] cursor-pointer"
                          >
                            <RotateCw className="h-3 w-3" aria-hidden="true" />
                            <span>Re-queue</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(rec.id)}
                          aria-label={`Delete '${rec.title}' from history`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#667080] hover:bg-[#FEECEC] hover:text-[#B42318] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

import {
  ArrowDown,
  ArrowUp,
  Download,
  Pause,
  Play,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  AUDIO_FORMATS,
  FORMAT_BY_ID,
  computeCompressionNote,
  formatBytes,
  formatDuration,
  formatElapsed,
  formatSpeed,
  resolveQualityPreset,
  type AudioFormatId,
} from '../shared/formats';
import type { QueueItem } from '../types/audio';

interface QueueListProps {
  items: QueueItem[];
  queuePaused: boolean;
  concurrency: number;
  activePreviewId: string | null;
  onToggleQueuePaused: () => void;
  onConcurrencyChange: (value: number) => void;
  onRetryAllFailed: () => void;
  onClearCompleted: () => void;
  onClearAll: () => void;
  onCancelItem: (localId: string) => void;
  onRetryItem: (localId: string) => void;
  onRemoveItem: (localId: string) => void;
  onMoveItem: (localId: string, direction: 'up' | 'down') => void;
  onChangeItemFormat: (localId: string, format: AudioFormatId) => void;
  onPlayItem: (item: QueueItem) => void;
  onQueueDemoSamples: () => void;
}

function getPhaseText(item: QueueItem, queuePaused: boolean): string {
  switch (item.phase) {
    case 'queued':
      return queuePaused ? 'Queued (paused)' : 'Queued';
    case 'paused':
      return 'Paused';
    case 'probing':
      return 'Inspecting media…';
    case 'downloading': {
      const bytesInfo = item.totalBytes
        ? `${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`
        : item.downloadedBytes > 0
          ? formatBytes(item.downloadedBytes)
          : 'Connecting…';
      return `Downloading ${item.progressPct}% · ${bytesInfo}`;
    }
    case 'converting': {
      const speedText = item.realtimeSpeed ? ` · ${item.realtimeSpeed >= 10 ? item.realtimeSpeed.toFixed(1) : item.realtimeSpeed.toFixed(2)}× realtime` : '';
      return `Converting ${item.progressPct}%${speedText}`;
    }
    case 'done': {
      const speed = formatSpeed(item.durationSec, item.elapsedMs);
      const elapsed = formatElapsed(item.elapsedMs);
      return `Ready · ${elapsed}${speed !== '—' ? ` · ${speed}` : ''}`;
    }
    case 'error':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
  }
}

export function QueueList({
  items,
  queuePaused,
  concurrency,
  activePreviewId,
  onToggleQueuePaused,
  onConcurrencyChange,
  onRetryAllFailed,
  onClearCompleted,
  onClearAll,
  onCancelItem,
  onRetryItem,
  onRemoveItem,
  onMoveItem,
  onChangeItemFormat,
  onPlayItem,
  onQueueDemoSamples,
}: QueueListProps) {
  const activeCount = items.filter((i) => i.phase === 'downloading' || i.phase === 'converting' || i.phase === 'probing').length;
  const queuedCount = items.filter((i) => i.phase === 'queued').length;
  const doneCount = items.filter((i) => i.phase === 'done').length;
  const failedCount = items.filter((i) => i.phase === 'error').length;

  const summaryParts = [
    activeCount > 0 ? `${activeCount} active` : null,
    queuedCount > 0 ? `${queuedCount} queued` : null,
    doneCount > 0 ? `${doneCount} ready` : null,
    failedCount > 0 ? `${failedCount} failed` : null,
  ].filter(Boolean);

  return (
    <section
      aria-labelledby="queue-heading"
      className="rounded-lg border border-[#DDE1E6] bg-white"
    >
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-[#DDE1E6] px-5 py-3.5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h2 id="queue-heading" className="font-display text-[15px] font-semibold text-[#14171C] whitespace-nowrap">
            Download &amp; Conversion Queue
          </h2>
          <p className="mt-0.5 font-mono text-[12px] text-[#5A6472] tabular-nums whitespace-nowrap">
            {summaryParts.length > 0 ? summaryParts.join(' · ') : '0 items'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 md:flex-nowrap shrink-0">
          <div className="flex items-center gap-1.5 mr-1">
            <label htmlFor="concurrency-select" className="text-[12px] text-[#5A6472] whitespace-nowrap">
              Parallel
            </label>
            <select
              id="concurrency-select"
              value={String(concurrency)}
              onChange={(e) => onConcurrencyChange(Number.parseInt(e.target.value, 10))}
              className="h-8 rounded-md border border-[#C7CDD6] bg-white px-2 text-[12px] font-mono text-[#14171C] cursor-pointer focus:border-[#C73A12] focus:outline-none"
            >
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">3</option>
            </select>
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={onToggleQueuePaused}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#14171C] whitespace-nowrap shrink-0 hover:bg-[#F5F6F7] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#C73A12]"
            >
              {queuePaused ? <Play className="h-3 w-3" aria-hidden="true" /> : <Pause className="h-3 w-3" aria-hidden="true" />}
              <span>{queuePaused ? 'Resume' : 'Pause'}</span>
            </button>
          )}

          {failedCount > 0 && (
            <button
              type="button"
              onClick={onRetryAllFailed}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#14171C] whitespace-nowrap shrink-0 hover:bg-[#F5F6F7] cursor-pointer"
            >
              <RotateCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry failed</span>
            </button>
          )}

          {doneCount > 0 && (
            <button
              type="button"
              onClick={onClearCompleted}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-[#4B5563] whitespace-nowrap shrink-0 hover:bg-[#F5F6F7] hover:text-[#14171C] cursor-pointer"
            >
              <span>Clear ready</span>
            </button>
          )}

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-[#667080] whitespace-nowrap shrink-0 hover:bg-[#FEECEC] hover:text-[#B42318] cursor-pointer"
            >
              <span>Clear all</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty state */}
      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="font-display text-[15px] font-semibold text-[#14171C]">
            Your conversion queue is empty
          </p>
          <p className="mt-1 max-w-[440px] text-[13px] text-[#5A6472]">
            Paste multiple online links above, drop local audio or video files, or load the studio reference batch to watch live progress bars and conversion speeds.
          </p>
          <button
            type="button"
            onClick={onQueueDemoSamples}
            className="mt-4 inline-flex items-center gap-2 rounded-md border border-[#C7CDD6] bg-white px-4 py-2 text-[13px] font-medium text-[#14171C] transition-colors hover:bg-[#F5F6F7] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
          >
            Load 4 studio reference clips
          </button>
        </div>
      ) : (
        <ul className="divide-y divide-[#EEF0F3]" data-testid="queue-list">
          {items.map((item, idx) => {
            const spec = FORMAT_BY_ID[item.options.format];
            const preset = resolveQualityPreset(item.options.format, item.options.qualityId);
            const isEditableFormat =
              item.phase === 'queued' || item.phase === 'paused' || item.phase === 'error' || item.phase === 'cancelled';
            const isRunning =
              item.phase === 'downloading' || item.phase === 'converting' || item.phase === 'probing';
            const isPreviewing = activePreviewId === item.serverJobId && item.serverJobId !== null;
            const sizeDelta = computeCompressionNote(item.sourceSizeBytes, item.outputSizeBytes);

            const barColor =
              item.phase === 'done'
                ? 'bg-[#15803D]'
                : item.phase === 'error'
                  ? 'bg-[#B42318]'
                  : item.phase === 'cancelled' || item.phase === 'paused'
                    ? 'bg-[#98A2B3]'
                    : 'bg-[#C73A12]';

            const phaseTextColor =
              item.phase === 'done'
                ? 'text-[#15803D]'
                : item.phase === 'error'
                  ? 'text-[#B42318]'
                  : 'text-[#4B5563]';

            const barWidth =
              item.phase === 'done'
                ? 100
                : item.phase === 'error'
                  ? Math.max(8, item.progressPct)
                  : Math.max(item.phase === 'queued' ? 0 : 4, item.progressPct);

            return (
              <li
                key={item.localId}
                className="px-5 py-4 transition-colors hover:bg-[#FAFBFB]"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="truncate text-[14px] font-semibold text-[#14171C]">
                        {item.title}
                      </span>
                      <span className="font-mono text-[12px] text-[#5A6472] tabular-nums">
                        {spec.shortLabel} · {preset.label}
                      </span>
                    </div>

                    <p className="mt-0.5 truncate text-[12px] text-[#5A6472] tabular-nums">
                      {[
                        item.sourceKind === 'url' ? item.sourceLabel : item.sourceKind === 'file' ? `Local file · ${item.sourceLabel}` : item.sourceLabel,
                        item.durationSec ? formatDuration(item.durationSec) : null,
                        item.outputSizeBytes
                          ? `${formatBytes(item.outputSizeBytes)}${sizeDelta ? ` (${sizeDelta})` : ''}`
                          : item.sourceSizeBytes
                            ? formatBytes(item.sourceSizeBytes)
                            : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  {/* Per-item controls */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isEditableFormat && (
                      <select
                        aria-label={`Output format for ${item.title}`}
                        value={item.options.format}
                        onChange={(e) => onChangeItemFormat(item.localId, e.target.value as AudioFormatId)}
                        className="h-8 rounded-md border border-[#C7CDD6] bg-white px-2 text-[12px] font-medium text-[#14171C] cursor-pointer focus:border-[#C73A12] focus:outline-none"
                      >
                        {AUDIO_FORMATS.map((fmt) => (
                          <option key={fmt.id} value={fmt.id}>
                            {fmt.shortLabel}
                          </option>
                        ))}
                      </select>
                    )}

                    {item.phase === 'done' && item.streamUrl && (
                      <button
                        type="button"
                        onClick={() => onPlayItem(item)}
                        aria-label={isPreviewing ? `Playing ${item.title}` : `Play ${item.title}`}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          isPreviewing
                            ? 'border-[#14171C] bg-[#14171C] text-white'
                            : 'border-[#C7CDD6] bg-white text-[#14171C] hover:bg-[#F5F6F7]'
                        }`}
                      >
                        {isPreviewing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        <span>{isPreviewing ? 'Playing' : 'Play'}</span>
                      </button>
                    )}

                    {item.phase === 'done' && item.downloadUrl && (
                      <a
                        href={item.downloadUrl}
                        download={item.outputFilename ?? `${item.title}.${spec.extension}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#C73A12] px-3 text-[12px] font-medium text-white whitespace-nowrap transition-colors hover:bg-[#A82F0D]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    )}

                    {(item.phase === 'error' || item.phase === 'cancelled') && (
                      <button
                        type="button"
                        onClick={() => onRetryItem(item.localId)}
                        aria-label={`Retry '${item.title}'`}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#14171C] hover:bg-[#F5F6F7] cursor-pointer"
                      >
                        <RotateCw className="h-3 w-3" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    )}

                    {isRunning && (
                      <button
                        type="button"
                        onClick={() => onCancelItem(item.localId)}
                        aria-label={`Cancel '${item.title}'`}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#4B5563] hover:bg-[#FEECEC] hover:text-[#B42318] cursor-pointer"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    )}

                    {items.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => onMoveItem(item.localId, 'up')}
                          disabled={idx === 0}
                          aria-label={`Move '${item.title}' up`}
                          className="flex h-8 w-7 items-center justify-center rounded-md text-[#5A6472] hover:bg-[#EEF0F3] hover:text-[#14171C] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveItem(item.localId, 'down')}
                          disabled={idx === items.length - 1}
                          aria-label={`Move '${item.title}' down`}
                          className="flex h-8 w-7 items-center justify-center rounded-md text-[#5A6472] hover:bg-[#EEF0F3] hover:text-[#14171C] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.localId)}
                      aria-label={`Remove '${item.title}'`}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-[#667080] hover:bg-[#FEECEC] hover:text-[#B42318] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Individual progress bar */}
                <div className="mt-3 flex items-center gap-3">
                  <div
                    role="progressbar"
                    aria-label={`Progress for ${item.title}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.phase === 'done' ? 100 : item.progressPct}
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E9ECEF]"
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${barColor}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <span className={`font-mono text-[11px] font-medium tabular-nums shrink-0 ${phaseTextColor}`}>
                    {getPhaseText(item, queuePaused)}
                  </span>
                </div>

                {item.phase === 'error' && item.error && (
                  <p role="alert" className="mt-2 text-[12px] text-[#B42318]">
                    {item.error}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

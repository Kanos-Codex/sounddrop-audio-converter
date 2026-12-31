import { useCallback, useEffect, useRef, useState } from 'react';
import { Header } from './components/Header';
import { LinkComposer } from './components/LinkComposer';
import { FormatInspector } from './components/FormatInspector';
import { QueueList } from './components/QueueList';
import { FormatsView } from './components/FormatsView';
import { HistoryView } from './components/HistoryView';
import { WaveformPlayer, type ActivePreviewTrack } from './components/WaveformPlayer';
import {
  FORMAT_BY_ID,
  SAMPLE_CLIPS,
  extractLabelFromUrl,
  formatBytes,
  formatElapsed,
  type AudioFormatId,
  type ConversionOptions,
  type SampleClip,
} from './shared/formats';
import {
  loadHistory,
  loadPreferences,
  prependHistoryRecord,
  saveHistory,
  savePreferences,
} from './utils/history';
import type {
  AppView,
  ComposerMode,
  DiscoveredTrack,
  HistoryRecord,
  InspectLinkResponse,
  QueueItem,
  ServerJobSnapshot,
} from './types/audio';
import type { RecorderSource } from './components/AudioRecorderPanel';

function makeLocalId(): string {
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildOptionsHeader(options: ConversionOptions): string {
  return encodeURIComponent(JSON.stringify(options));
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('converter');
  const [composerMode, setComposerMode] = useState<ComposerMode>('links');
  const [recordPrefill, setRecordPrefill] = useState<{ title?: string; source?: RecorderSource }>({});
  const [options, setOptions] = useState<ConversionOptions>(() => loadPreferences());
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [history, setHistory] = useState<HistoryRecord[]>(() => loadHistory());
  const [queuePaused, setQueuePaused] = useState(false);
  const [concurrency, setConcurrency] = useState(2);
  const [previewTrack, setPreviewTrack] = useState<ActivePreviewTrack | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const eventSourcesRef = useRef<Map<string, EventSource>>(new Map());
  const startedIdsRef = useRef<Set<string>>(new Set());
  const queueRef = useRef<QueueItem[]>([]);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3200);
  }, []);

  useEffect(() => {
    savePreferences(options);
  }, [options]);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  useEffect(() => {
    const sources = eventSourcesRef.current;
    return () => {
      for (const es of sources.values()) {
        es.close();
      }
      sources.clear();
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const handleFormatChange = useCallback((nextFormat: AudioFormatId) => {
    const spec = FORMAT_BY_ID[nextFormat];
    setOptions((prev) => ({
      ...prev,
      format: nextFormat,
      qualityId: spec.defaultQualityId,
      sampleRate: nextFormat === 'opus' ? 48000 : prev.sampleRate,
    }));
  }, []);

  const applyServerSnapshot = useCallback(
    (localId: string, snap: ServerJobSnapshot) => {
      const existingItem = queueRef.current.find((q) => q.localId === localId);
      setQueue((prev) =>
        prev.map((item) => {
          if (item.localId !== localId) return item;
          return {
            ...item,
            serverJobId: snap.id,
            title: snap.title || item.title,
            artist: snap.artist ?? item.artist,
            album: snap.album ?? item.album,
            platform: snap.platform ?? item.platform,
            artworkUrl: snap.artworkUrl ?? item.artworkUrl,
            availability: snap.availability ?? item.availability,
            phase: snap.phase === 'queued' ? 'downloading' : snap.phase,
            progressPct: snap.progressPct,
            downloadedBytes: snap.downloadedBytes,
            totalBytes: snap.totalBytes,
            sourceSizeBytes: snap.sourceSizeBytes ?? item.sourceSizeBytes,
            outputSizeBytes: snap.outputSizeBytes ?? item.outputSizeBytes,
            outputFilename: snap.outputFilename || item.outputFilename,
            durationSec: snap.durationSec ?? item.durationSec,
            sampleRate: snap.sampleRate ?? item.sampleRate,
            channels: snap.channels ?? item.channels,
            elapsedMs: snap.elapsedMs ?? item.elapsedMs,
            realtimeSpeed: snap.realtimeSpeed ?? item.realtimeSpeed,
            error: snap.error,
            downloadUrl: snap.downloadUrl,
            streamUrl: snap.streamUrl,
            completedAt: snap.completedAt,
          };
        }),
      );

      if (snap.phase === 'done' && snap.completedAt !== null) {
        const completedAt = snap.completedAt;
        const record: HistoryRecord = {
          id: snap.id,
          title: snap.title,
          artist: snap.artist ?? existingItem?.artist ?? null,
          platform: snap.platform ?? existingItem?.platform ?? null,
          artworkUrl: snap.artworkUrl ?? existingItem?.artworkUrl ?? null,
          availability: snap.availability ?? existingItem?.availability,
          sourceKind: existingItem?.sourceKind ?? snap.sourceKind,
          sourceUrl: existingItem?.sourceUrl,
          sampleId: existingItem?.sampleId,
          sourceLabel: snap.sourceLabel,
          format: snap.format,
          qualityLabel: snap.qualityLabel,
          outputFilename: snap.outputFilename,
          sourceSizeBytes: snap.sourceSizeBytes,
          outputSizeBytes: snap.outputSizeBytes,
          durationSec: snap.durationSec,
          sampleRate: snap.sampleRate,
          channels: snap.channels,
          elapsedMs: snap.elapsedMs,
          realtimeSpeed: snap.realtimeSpeed,
          completedAt,
          downloadUrl: snap.downloadUrl,
          streamUrl: snap.streamUrl,
        };
        setHistory((prevHistory) => prependHistoryRecord(prevHistory, record));
      }
    },
    [],
  );

  const subscribeProgress = useCallback(
    (localId: string, serverJobId: string) => {
      const existing = eventSourcesRef.current.get(localId);
      if (existing) {
        existing.close();
      }

      const es = new EventSource(`/api/jobs/${encodeURIComponent(serverJobId)}/events`);
      eventSourcesRef.current.set(localId, es);

      es.onmessage = (event) => {
        try {
          const snap = JSON.parse(event.data) as ServerJobSnapshot;
          applyServerSnapshot(localId, snap);
          if (snap.phase === 'done' || snap.phase === 'error' || snap.phase === 'cancelled') {
            es.close();
            eventSourcesRef.current.delete(localId);
          }
        } catch {
          // ignore malformed event chunk
        }
      };

      es.onerror = () => {
        es.close();
        eventSourcesRef.current.delete(localId);
        // Fallback single status poll in case SSE dropped after finishing
        void fetch(`/api/jobs/${encodeURIComponent(serverJobId)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((snap: ServerJobSnapshot | null) => {
            if (snap) applyServerSnapshot(localId, snap);
          })
          .catch(() => {});
      };
    },
    [applyServerSnapshot],
  );

  const startQueueItem = useCallback(
    async (item: QueueItem) => {
      setQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? {
                ...q,
                phase: item.sourceKind === 'url' ? 'downloading' : 'converting',
                progressPct: 4,
                error: null,
              }
            : q,
        ),
      );

      try {
        let res: Response;
        if (item.sourceKind === 'url') {
          res = await fetch('/api/convert/url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: item.sourceUrl, options: item.options }),
          });
        } else if (item.sourceKind === 'sample') {
          res = await fetch('/api/convert/sample', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sampleId: item.sampleId, options: item.options }),
          });
        } else if ((item.sourceKind === 'file' || item.sourceKind === 'recording') && item.file) {
          res = await fetch('/api/convert/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-File-Name': encodeURIComponent(item.file.name),
              'X-Source-Kind': item.sourceKind,
              'X-Conversion-Options': buildOptionsHeader(item.options),
            },
            body: item.file,
          });
        } else {
          throw new Error('Missing audio source for this queued item.');
        }

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Could not start conversion.');
        }

        const snap = data as ServerJobSnapshot;
        applyServerSnapshot(item.localId, snap);
        if (snap.phase !== 'done' && snap.phase !== 'error' && snap.phase !== 'cancelled') {
          subscribeProgress(item.localId, snap.id);
        }
      } catch (err) {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  phase: 'error',
                  progressPct: 0,
                  error: err instanceof Error ? err.message : 'Conversion failed.',
                }
              : q,
          ),
        );
      }
    },
    [applyServerSnapshot, subscribeProgress],
  );

  // Batch queue dispatcher respecting concurrency & pause state
  useEffect(() => {
    if (queuePaused) return;
    const runningCount = queue.filter(
      (i) => i.phase === 'downloading' || i.phase === 'converting' || i.phase === 'probing',
    ).length;
    const slots = Math.max(0, concurrency - runningCount);
    if (slots === 0) return;

    const candidates = queue
      .filter((i) => i.phase === 'queued' && !startedIdsRef.current.has(i.localId))
      .slice(0, slots);

    for (const item of candidates) {
      startedIdsRef.current.add(item.localId);
      void startQueueItem(item);
    }
  }, [queue, queuePaused, concurrency, startQueueItem]);

  const handleQueueUrls = useCallback(
    (urls: string[]) => {
      const nextItems: QueueItem[] = urls.map((url) => ({
        localId: makeLocalId(),
        serverJobId: null,
        sourceKind: 'url',
        sourceUrl: url,
        title: options.title || extractLabelFromUrl(url),
        sourceLabel: url,
        sourceSizeBytes: null,
        durationSec: null,
        sampleRate: null,
        channels: null,
        options: { ...options },
        phase: 'queued',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: null,
        outputFilename: null,
        outputSizeBytes: null,
        elapsedMs: null,
        realtimeSpeed: null,
        error: null,
        downloadUrl: null,
        streamUrl: null,
        createdAt: Date.now(),
        completedAt: null,
      }));
      setQueue((prev) => [...nextItems, ...prev]);
      showNotice(
        urls.length === 1
          ? `Added link to queue (${FORMAT_BY_ID[options.format].shortLabel})`
          : `Added ${urls.length} links to queue (${FORMAT_BY_ID[options.format].shortLabel})`,
      );
    },
    [options, showNotice],
  );

  const handleQueueInspectedLink = useCallback(
    (info: InspectLinkResponse) => {
      const item: QueueItem = {
        localId: makeLocalId(),
        serverJobId: null,
        sourceKind: 'url',
        sourceUrl: info.url,
        externalUrl: info.url,
        title: options.title || info.title || extractLabelFromUrl(info.url),
        artist: info.artist,
        album: info.album,
        platform: info.platform,
        artworkUrl: info.artworkUrl,
        availability: info.status === 'preview' ? 'preview' : 'full',
        sourceLabel: info.sourceNote || info.url,
        sourceSizeBytes: null,
        durationSec: info.status === 'preview' ? 30 : null,
        sampleRate: null,
        channels: null,
        options: {
          ...options,
          artist: options.artist || info.artist || '',
          album: options.album || info.album || '',
        },
        phase: 'queued',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: null,
        outputFilename: null,
        outputSizeBytes: null,
        elapsedMs: null,
        realtimeSpeed: null,
        error: null,
        downloadUrl: null,
        streamUrl: null,
        createdAt: Date.now(),
        completedAt: null,
      };
      setQueue((prev) => [item, ...prev]);
      showNotice(
        info.status === 'preview'
          ? `Queued 30s official preview as ${FORMAT_BY_ID[options.format].shortLabel}`
          : `Queued '${item.title}' as ${FORMAT_BY_ID[options.format].shortLabel}`,
      );
    },
    [options, showNotice],
  );

  const handleAddMetadataOnlyItem = useCallback(
    (info: InspectLinkResponse) => {
      const item: QueueItem = {
        localId: makeLocalId(),
        serverJobId: null,
        sourceKind: 'url',
        sourceUrl: info.url,
        externalUrl: info.url,
        title: info.title || extractLabelFromUrl(info.url),
        artist: info.artist,
        album: info.album,
        platform: info.platform,
        artworkUrl: info.artworkUrl,
        availability: 'metadata_only',
        statusNote: info.message || 'This platform protects full tracks behind streaming playback.',
        sourceLabel: info.sourceNote || info.url,
        sourceSizeBytes: null,
        durationSec: null,
        sampleRate: null,
        channels: null,
        options: { ...options },
        phase: 'metadata_only',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: null,
        outputFilename: null,
        outputSizeBytes: null,
        elapsedMs: null,
        realtimeSpeed: null,
        error: null,
        downloadUrl: null,
        streamUrl: null,
        createdAt: Date.now(),
        completedAt: null,
      };
      setQueue((prev) => [item, ...prev]);
      showNotice(`Saved '${item.title}' as metadata-only card`);
    },
    [options, showNotice],
  );

  const handleQueueDiscoveredTracks = useCallback(
    (tracks: DiscoveredTrack[], parent: InspectLinkResponse) => {
      const nextItems: QueueItem[] = tracks.map((track) => ({
        localId: makeLocalId(),
        serverJobId: null,
        sourceKind: 'url',
        sourceUrl: track.url,
        title: track.title || extractLabelFromUrl(track.url),
        artist: track.artist || parent.artist,
        album: track.album || parent.album,
        platform: parent.platform,
        artworkUrl: track.artworkUrl || parent.artworkUrl,
        availability: track.availability ?? 'full',
        sourceLabel: track.sourceNote || parent.title,
        sourceSizeBytes: null,
        durationSec: null,
        sampleRate: null,
        channels: null,
        options: {
          ...options,
          artist: options.artist || track.artist || parent.artist || '',
          album: options.album || track.album || parent.album || '',
        },
        phase: 'queued',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: null,
        outputFilename: null,
        outputSizeBytes: null,
        elapsedMs: null,
        realtimeSpeed: null,
        error: null,
        downloadUrl: null,
        streamUrl: null,
        createdAt: Date.now(),
        completedAt: null,
      }));
      setQueue((prev) => [...nextItems, ...prev]);
      showNotice(`Queued ${nextItems.length} track${nextItems.length === 1 ? '' : 's'} as ${FORMAT_BY_ID[options.format].shortLabel}`);
    },
    [options, showNotice],
  );

  const handleSubmitRecording = useCallback(
    (blob: Blob, filename: string, title: string) => {
      const file = new File([blob], filename, { type: blob.type || 'audio/webm' });
      const item: QueueItem = {
        localId: makeLocalId(),
        serverJobId: null,
        sourceKind: 'recording',
        file,
        title,
        platform: 'Browser Recorder',
        sourceLabel: filename,
        sourceSizeBytes: file.size,
        durationSec: null,
        sampleRate: null,
        channels: null,
        options: { ...options, title },
        phase: 'queued',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: file.size,
        outputFilename: null,
        outputSizeBytes: null,
        elapsedMs: null,
        realtimeSpeed: null,
        error: null,
        downloadUrl: null,
        streamUrl: null,
        createdAt: Date.now(),
        completedAt: null,
      };
      setQueue((prev) => [item, ...prev]);
      setActiveView('converter');
      showNotice(`Queued recording '${title}' as ${FORMAT_BY_ID[options.format].shortLabel}`);
    },
    [options, showNotice],
  );

  const handleRecordWithPrefill = useCallback((title: string) => {
    setRecordPrefill({ title, source: 'tab' });
    setComposerMode('record');
    setActiveView('converter');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleQueueFiles = useCallback(
    (files: File[]) => {
      const nextItems: QueueItem[] = files.map((file) => ({
        localId: makeLocalId(),
        serverJobId: null,
        sourceKind: 'file',
        file,
        title: options.title || file.name.replace(/\.[^.]{1,8}$/, ''),
        sourceLabel: file.name,
        sourceSizeBytes: file.size,
        durationSec: null,
        sampleRate: null,
        channels: null,
        options: { ...options },
        phase: 'queued',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: file.size,
        outputFilename: null,
        outputSizeBytes: null,
        elapsedMs: null,
        realtimeSpeed: null,
        error: null,
        downloadUrl: null,
        streamUrl: null,
        createdAt: Date.now(),
        completedAt: null,
      }));
      setQueue((prev) => [...nextItems, ...prev]);
      setActiveView('converter');
      showNotice(
        files.length === 1
          ? `Queued '${files[0].name}' as ${FORMAT_BY_ID[options.format].shortLabel}`
          : `Queued ${files.length} files as ${FORMAT_BY_ID[options.format].shortLabel}`,
      );
    },
    [options, showNotice],
  );

  const handleQueueSamples = useCallback(
    (samples: SampleClip[]) => {
      const nextItems: QueueItem[] = samples.map((clip) => ({
        localId: makeLocalId(),
        serverJobId: null,
        sourceKind: 'sample',
        sampleId: clip.id,
        title: clip.title,
        sourceLabel: `Reference clip · ${clip.sourceFormat}`,
        sourceSizeBytes: null,
        durationSec: clip.durationSec,
        sampleRate: null,
        channels: 2,
        options: { ...options },
        phase: 'queued',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: null,
        outputFilename: null,
        outputSizeBytes: null,
        elapsedMs: null,
        realtimeSpeed: null,
        error: null,
        downloadUrl: null,
        streamUrl: null,
        createdAt: Date.now(),
        completedAt: null,
      }));
      setQueue((prev) => [...nextItems, ...prev]);
      setActiveView('converter');
      showNotice(
        samples.length === 1
          ? `Queued '${samples[0].title}' as ${FORMAT_BY_ID[options.format].shortLabel}`
          : `Queued ${samples.length} reference clips as ${FORMAT_BY_ID[options.format].shortLabel}`,
      );
    },
    [options, showNotice],
  );

  const handleCancelItem = useCallback((localId: string) => {
    const es = eventSourcesRef.current.get(localId);
    if (es) {
      es.close();
      eventSourcesRef.current.delete(localId);
    }
    setQueue((prev) =>
      prev.map((item) => {
        if (item.localId !== localId) return item;
        if (item.serverJobId) {
          void fetch(`/api/jobs/${encodeURIComponent(item.serverJobId)}`, { method: 'DELETE' }).catch(() => {});
        }
        return { ...item, phase: 'cancelled', error: 'Cancelled' };
      }),
    );
  }, []);

  const handleRetryItem = useCallback((localId: string) => {
    startedIdsRef.current.delete(localId);
    setQueuePaused(false);
    setQueue((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? {
              ...item,
              serverJobId: null,
              phase: 'queued',
              progressPct: 0,
              downloadedBytes: 0,
              outputSizeBytes: null,
              elapsedMs: null,
              realtimeSpeed: null,
              error: null,
              downloadUrl: null,
              streamUrl: null,
              completedAt: null,
            }
          : item,
      ),
    );
  }, []);

  const handleRetryAllFailed = useCallback(() => {
    setQueuePaused(false);
    setQueue((prev) =>
      prev.map((item) => {
        if (item.phase !== 'error' && item.phase !== 'cancelled') return item;
        startedIdsRef.current.delete(item.localId);
        return {
          ...item,
          serverJobId: null,
          phase: 'queued',
          progressPct: 0,
          downloadedBytes: 0,
          error: null,
        };
      }),
    );
  }, []);

  const handleRemoveItem = useCallback((localId: string) => {
    const es = eventSourcesRef.current.get(localId);
    if (es) {
      es.close();
      eventSourcesRef.current.delete(localId);
    }
    startedIdsRef.current.delete(localId);
    setQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.serverJobId) {
        setPreviewTrack((curr) => (curr?.id === target.serverJobId ? null : curr));
        void fetch(`/api/jobs/${encodeURIComponent(target.serverJobId)}`, { method: 'DELETE' }).catch(() => {});
      }
      return prev.filter((i) => i.localId !== localId);
    });
  }, []);

  const handleMoveItem = useCallback((localId: string, direction: 'up' | 'down') => {
    setQueue((prev) => {
      const idx = prev.findIndex((i) => i.localId === localId);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  }, []);

  const handleChangeItemFormat = useCallback((localId: string, format: AudioFormatId) => {
    const spec = FORMAT_BY_ID[format];
    setQueue((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? {
              ...item,
              options: {
                ...item.options,
                format,
                qualityId: spec.defaultQualityId,
                sampleRate: format === 'opus' ? 48000 : item.options.sampleRate,
              },
            }
          : item,
      ),
    );
  }, []);

  const handleClearCompleted = useCallback(() => {
    setQueue((prev) => prev.filter((item) => item.phase !== 'done'));
  }, []);

  const handleClearAll = useCallback(() => {
    for (const es of eventSourcesRef.current.values()) es.close();
    eventSourcesRef.current.clear();
    startedIdsRef.current.clear();
    setQueue((prev) => {
      for (const item of prev) {
        if (item.serverJobId && (item.phase === 'downloading' || item.phase === 'converting')) {
          void fetch(`/api/jobs/${encodeURIComponent(item.serverJobId)}`, { method: 'DELETE' }).catch(() => {});
        }
      }
      return [];
    });
    setPreviewTrack(null);
  }, []);

  const handlePlayQueueItem = useCallback((item: QueueItem) => {
    if (!item.streamUrl || !item.serverJobId) return;
    setPreviewTrack((curr) => {
      if (curr?.id === item.serverJobId) return null;
      const spec = FORMAT_BY_ID[item.options.format];
      return {
        id: item.serverJobId!,
        title: item.title,
        meta: `${spec.shortLabel} · ${formatBytes(item.outputSizeBytes)} · ${formatElapsed(item.elapsedMs)}`,
        streamUrl: item.streamUrl!,
        downloadUrl: item.downloadUrl,
        filename: item.outputFilename ?? `${item.title}.${spec.extension}`,
      };
    });
  }, []);

  const handlePlayHistoryRecord = useCallback((rec: HistoryRecord) => {
    if (!rec.streamUrl) return;
    const spec = FORMAT_BY_ID[rec.format];
    setPreviewTrack({
      id: rec.id,
      title: rec.title,
      meta: `${spec.shortLabel} · ${formatBytes(rec.outputSizeBytes)} · ${formatElapsed(rec.elapsedMs)}`,
      streamUrl: rec.streamUrl,
      downloadUrl: rec.downloadUrl,
      filename: rec.outputFilename,
    });
    setActiveView('converter');
  }, []);

  const handleReconvertHistory = useCallback(
    (rec: HistoryRecord) => {
      if (rec.sourceKind === 'sample' && rec.sampleId) {
        const clip = SAMPLE_CLIPS.find((c) => c.id === rec.sampleId);
        if (clip) {
          handleQueueSamples([clip]);
          return;
        }
      }
      if (rec.sourceUrl) {
        handleQueueUrls([rec.sourceUrl]);
        setActiveView('converter');
      }
    },
    [handleQueueSamples, handleQueueUrls],
  );

  const activeQueueCount = queue.filter(
    (i) => i.phase === 'queued' || i.phase === 'downloading' || i.phase === 'converting',
  ).length;

  return (
    <div className="min-h-screen bg-[#F5F6F7] text-[#14171C] flex flex-col">
      <Header
        activeView={activeView}
        onSelectView={setActiveView}
        onAddFilesClick={() => fileInputRef.current?.click()}
        activeQueueCount={activeQueueCount}
        historyCount={history.length}
      />

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,video/*,.mp3,.wav,.flac,.m4a,.ogg,.opus,.aac,.aiff,.mp4,.webm,.mov,.mkv,.avi,.m4v"
        className="sr-only"
        aria-label="Choose audio or video files to convert"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) handleQueueFiles(files);
          e.target.value = '';
        }}
      />

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 sm:px-8 py-6">
        {activeView === 'converter' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
            <div className="min-w-0 space-y-5">
              <LinkComposer
                mode={composerMode}
                onModeChange={setComposerMode}
                options={options}
                prefillRecordTitle={recordPrefill.title}
                preferredRecordSource={recordPrefill.source}
                onFormatChange={handleFormatChange}
                onQueueUrls={handleQueueUrls}
                onQueueInspectedLink={handleQueueInspectedLink}
                onQueueDiscoveredTracks={handleQueueDiscoveredTracks}
                onAddMetadataOnlyItem={handleAddMetadataOnlyItem}
                onQueueFiles={handleQueueFiles}
                onSubmitRecording={handleSubmitRecording}
                onQueueSamples={handleQueueSamples}
                onBrowseFiles={() => fileInputRef.current?.click()}
                onRecordFromInspect={handleRecordWithPrefill}
              />

              <WaveformPlayer
                track={previewTrack}
                onClose={() => setPreviewTrack(null)}
              />

              <QueueList
                items={queue}
                queuePaused={queuePaused}
                concurrency={concurrency}
                activePreviewId={previewTrack?.id ?? null}
                onToggleQueuePaused={() => setQueuePaused((p) => !p)}
                onConcurrencyChange={setConcurrency}
                onRetryAllFailed={handleRetryAllFailed}
                onClearCompleted={handleClearCompleted}
                onClearAll={handleClearAll}
                onCancelItem={handleCancelItem}
                onRetryItem={handleRetryItem}
                onRemoveItem={handleRemoveItem}
                onMoveItem={handleMoveItem}
                onChangeItemFormat={handleChangeItemFormat}
                onPlayItem={handlePlayQueueItem}
                onRecordForItem={(item) => handleRecordWithPrefill(item.title)}
                onUploadFile={() => fileInputRef.current?.click()}
                onQueueDemoSamples={() => handleQueueSamples(SAMPLE_CLIPS)}
              />
            </div>

            <div className="lg:sticky lg:top-20">
              <FormatInspector
                options={options}
                onChange={setOptions}
                onFormatChange={handleFormatChange}
              />
            </div>
          </div>
        )}

        {activeView === 'formats' && (
          <FormatsView
            selectedFormat={options.format}
            onSelectFormat={(fmt) => {
              handleFormatChange(fmt);
              setActiveView('converter');
              showNotice(`Output format set to ${FORMAT_BY_ID[fmt].shortLabel}`);
            }}
          />
        )}

        {activeView === 'history' && (
          <HistoryView
            records={history}
            onPlayRecord={handlePlayHistoryRecord}
            onReconvertRecord={handleReconvertHistory}
            onDeleteRecord={(id) => setHistory((prev) => prev.filter((r) => r.id !== id))}
            onClearHistory={() => {
              setHistory([]);
              showNotice('Conversion history cleared');
            }}
            onGoToConverter={() => setActiveView('converter')}
          />
        )}
      </main>

      <footer className="border-t border-[#DDE1E6] bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-1 px-4 sm:px-8 py-4 text-[12px] text-[#5A6472] sm:flex-row sm:items-center sm:justify-between">
          <span>Sounddrop — Multi-format audio converter for direct links, web pages &amp; RSS feeds</span>
          <span>MP3 · WAV · FLAC · M4A · ALAC · OGG · Opus · Up to 100 MB per file</span>
        </div>
      </footer>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-5 z-40 rounded-md bg-[#14171C] px-4 py-2.5 text-[13px] font-medium text-white shadow-lg"
        >
          {notice}
        </div>
      )}
    </div>
  );
}

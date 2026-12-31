import { useMemo, useRef, useState, type DragEvent } from 'react';
import {
  ArrowDownToLine,
  ChevronDown,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Mic,
  Music2,
  Search,
  Shuffle,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AUDIO_FORMATS,
  FORMAT_BY_ID,
  SAMPLE_CLIPS,
  formatBytes,
  formatDuration,
  parseBatchLinks,
  resolveQualityPreset,
  type AudioFormatId,
  type ConversionOptions,
  type SampleClip,
} from '../shared/formats';
import {
  EXAMPLE_LINK_POOL,
  buildRandomPlaceholder,
  pickRandomBatchUrls,
  pickRandomExampleLinks,
  type ExampleLink,
} from '../shared/exampleLinks';
import type { ComposerMode, DiscoveredTrack, InspectLinkResponse } from '../types/audio';
import { AudioRecorderPanel, type RecorderSource } from './AudioRecorderPanel';
import { TrackPickerDrawer } from './TrackPickerDrawer';

interface LinkComposerProps {
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
  options: ConversionOptions;
  prefillRecordTitle?: string;
  preferredRecordSource?: RecorderSource;
  onFormatChange: (format: AudioFormatId) => void;
  onQueueUrls: (urls: string[]) => void;
  onQueueInspectedLink: (info: InspectLinkResponse) => void;
  onQueueDiscoveredTracks: (tracks: DiscoveredTrack[], parent: InspectLinkResponse) => void;
  onAddMetadataOnlyItem: (info: InspectLinkResponse) => void;
  onQueueFiles: (files: File[]) => void;
  onSubmitRecording: (blob: Blob, filename: string, title: string) => void;
  onQueueSamples: (samples: SampleClip[]) => void;
  onBrowseFiles: () => void;
  onRecordFromInspect: (title: string) => void;
}

const MEDIA_EXT_RE = /\.(mp3|wav|flac|m4a|ogg|opus|aac|aiff|wma|mp4|webm|mov|mkv|avi|m4v)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|mkv|avi|m4v)$/i;

function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);
}

function isSupportedMediaFile(file: File): boolean {
  return file.type.startsWith('audio/') || file.type.startsWith('video/') || MEDIA_EXT_RE.test(file.name);
}

function safeExternalHref(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function LinkComposer({
  mode,
  onModeChange,
  options,
  prefillRecordTitle,
  preferredRecordSource,
  onFormatChange,
  onQueueUrls,
  onQueueInspectedLink,
  onQueueDiscoveredTracks,
  onAddMetadataOnlyItem,
  onQueueFiles,
  onSubmitRecording,
  onQueueSamples,
  onBrowseFiles,
  onRecordFromInspect,
}: LinkComposerProps) {
  const [linkInput, setLinkInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isSubmittingSingle, setIsSubmittingSingle] = useState(false);
  const [inspection, setInspection] = useState<InspectLinkResponse | null>(null);
  const [inspectArtError, setInspectArtError] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [exampleLinks, setExampleLinks] = useState<ExampleLink[]>(() =>
    pickRandomExampleLinks(EXAMPLE_LINK_POOL, 4),
  );
  const [placeholderText, setPlaceholderText] = useState<string>(() =>
    buildRandomPlaceholder(EXAMPLE_LINK_POOL),
  );

  const localDropInputRef = useRef<HTMLInputElement | null>(null);

  const handleShuffleExamples = () => {
    setExampleLinks((prev) =>
      pickRandomExampleLinks(
        EXAMPLE_LINK_POOL,
        4,
        Math.random,
        prev.map((item) => item.id),
      ),
    );
    setPlaceholderText(buildRandomPlaceholder(EXAMPLE_LINK_POOL));
  };

  const handleUseExample = (url: string) => {
    setLinkInput(url);
    setInputError(null);
    setInspectError(null);
    setInspection(null);
  };

  const handleFillRandomBatch = () => {
    const batch = pickRandomBatchUrls(EXAMPLE_LINK_POOL, 3);
    setLinkInput(batch.join('\n'));
    setInputError(null);
    setInspectError(null);
    setInspection(null);
  };

  const parsed = useMemo(() => parseBatchLinks(linkInput), [linkInput]);
  const activeFormat = FORMAT_BY_ID[options.format];
  const activePreset = resolveQualityPreset(options.format, options.qualityId);

  const runInspect = async (url: string): Promise<InspectLinkResponse | null> => {
    setInspectError(null);
    setInspectArtError(false);
    const res = await fetch('/api/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Could not inspect that link.');
    }
    return data as InspectLinkResponse;
  };

  const handleSubmit = async () => {
    setInspectError(null);
    if (!linkInput.trim()) {
      setInputError('Paste at least one direct online audio, video, podcast RSS, or streaming link.');
      return;
    }
    if (parsed.links.length === 0) {
      setInputError(
        `No valid http:// or https:// links found. Check: ${parsed.invalidLines[0]?.slice(0, 60) ?? 'your input'}.`,
      );
      return;
    }

    if (parsed.invalidLines.length > 0) {
      setInputError(
        `Skipped ${parsed.invalidLines.length} invalid line${parsed.invalidLines.length === 1 ? '' : 's'} — processing ${parsed.links.length} valid link${parsed.links.length === 1 ? '' : 's'}.`,
      );
    } else {
      setInputError(null);
    }

    // Multiple links go directly into batch queue
    if (parsed.links.length > 1) {
      setInspection(null);
      onQueueUrls(parsed.links);
      setLinkInput(parsed.invalidLines.join('\n'));
      return;
    }

    // Single link: inspect first so protected links become metadata cards and feeds open the picker
    const targetUrl = parsed.links[0];
    setIsSubmittingSingle(true);
    try {
      const info = await runInspect(targetUrl);
      if (!info) return;

      if (info.status === 'multi') {
        setInspection(info);
        return;
      }

      if (info.status === 'metadata_only') {
        setInspection(null);
        onAddMetadataOnlyItem(info);
        setLinkInput(parsed.invalidLines.join('\n'));
        return;
      }

      // direct or preview
      setInspection(null);
      onQueueInspectedLink(info);
      setLinkInput(parsed.invalidLines.join('\n'));
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Network error while checking link.');
    } finally {
      setIsSubmittingSingle(false);
    }
  };

  const handleInspectClick = async () => {
    if (parsed.links.length !== 1) return;
    setIsInspecting(true);
    setInspectError(null);
    setInspection(null);
    setInspectArtError(false);
    try {
      const info = await runInspect(parsed.links[0]);
      if (info) setInspection(info);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Network error while inspecting link.');
    } finally {
      setIsInspecting(false);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files).filter(isSupportedMediaFile);
    if (files.length > 0) {
      setInputError(null);
      if (mode === 'files') {
        setStagedFiles((prev) => [...prev, ...files]);
      } else {
        onQueueFiles(files);
      }
    } else {
      setInputError('Please drop audio or video files (.mp3, .wav, .flac, .m4a, .ogg, .opus, .mp4, .mov, .webm, .mkv).');
    }
  };

  const handleQueueStagedFiles = () => {
    if (stagedFiles.length === 0) return;
    onQueueFiles(stagedFiles);
    setStagedFiles([]);
  };

  const modeTabs: Array<{ id: ComposerMode; label: string; icon: typeof Link2 }> = [
    { id: 'links', label: 'Online Links', icon: Link2 },
    { id: 'record', label: 'Record Audio', icon: Mic },
    { id: 'files', label: 'Video / Files', icon: Film },
  ];

  const renderFormatSelect = (id: string) => (
    <div className="flex-1 min-w-0 sm:max-w-[240px]">
      <label htmlFor={id} className="mb-1.5 block text-[12px] font-medium text-[#4B5563]">
        Output format
      </label>
      <div className="relative">
        <select
          id={id}
          value={options.format}
          onChange={(e) => onFormatChange(e.target.value as AudioFormatId)}
          className="h-10 w-full appearance-none rounded-md border border-[#C7CDD6] bg-white pl-3 pr-9 text-[13px] font-medium text-[#14171C] transition-colors hover:border-[#8D97A5] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15 cursor-pointer"
        >
          {AUDIO_FORMATS.map((fmt) => (
            <option key={fmt.id} value={fmt.id}>
              {fmt.shortLabel} — {fmt.lossless ? 'Lossless' : 'Compressed'} (.{fmt.extension})
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-[#5A6472]"
          aria-hidden="true"
        />
      </div>
    </div>
  );

  const inspectExternalHref = safeExternalHref(inspection?.url);

  return (
    <section
      aria-labelledby="composer-heading"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-lg border bg-white p-5 sm:p-6 transition-colors ${
        isDragging ? 'border-[#C73A12] bg-[#F9EFEA]/40' : 'border-[#DDE1E6]'
      }`}
    >
      <div className="mb-4 space-y-3">
        <div className="flex flex-col gap-1 min-w-0">
          <h1
            id="composer-heading"
            className="font-display text-[22px] sm:text-[26px] font-bold tracking-[-0.025em] text-[#14171C] leading-tight"
          >
            Convert online links &amp; audio files
          </h1>
          <p className="text-[14px] text-[#4B5563]">
            Extract public audio &amp; RSS feeds, check streaming previews, record browser audio, or pull audio from local videos.
          </p>
        </div>

        {/* Segmented mode switcher */}
        <div
          className="grid w-full grid-cols-3 rounded-lg bg-[#EAECEF] p-1 sm:inline-flex sm:w-auto"
          role="tablist"
          aria-label="Input mode"
        >
          {modeTabs.map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            const shortLabel = tab.id === 'links' ? 'Links' : tab.id === 'record' ? 'Record' : 'Files';
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onModeChange(tab.id)}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-2 sm:px-3.5 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'bg-white text-[#14171C] shadow-sm' : 'text-[#4B5563] hover:text-[#14171C]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode 1: Online Links */}
      {mode === 'links' && (
        <>
          <div className="space-y-2">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
              <label htmlFor="batch-url-input" className="text-[13px] font-medium text-[#14171C]">
                Online media links
              </label>
              <span className="font-mono text-[12px] text-[#5A6472] tabular-nums">
                {parsed.links.length > 0
                  ? `${parsed.links.length} link${parsed.links.length === 1 ? '' : 's'} detected`
                  : 'Direct files · Web pages · RSS feeds'}
                {parsed.invalidLines.length > 0 && ` · ${parsed.invalidLines.length} invalid`}
              </span>
            </div>

            <textarea
              id="batch-url-input"
              rows={3}
              value={linkInput}
              onChange={(e) => {
                setLinkInput(e.target.value);
                if (inputError) setInputError(null);
                if (inspectError) setInspectError(null);
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={placeholderText}
              className="min-h-[96px] w-full resize-y rounded-md border border-[#C7CDD6] bg-[#FAFBFB] px-3.5 py-2.5 font-mono text-[13px] leading-relaxed text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
            />

            {inputError && (
              <p role="alert" className="text-[13px] text-[#B42318]">
                {inputError}
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            {renderFormatSelect('quick-format-select')}

            <div className="flex flex-wrap items-center gap-2 sm:flex-1">
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={isSubmittingSingle}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#C73A12] px-4 text-[13px] font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#A82F0D] disabled:opacity-65 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
              >
                {isSubmittingSingle ? (
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <ArrowDownToLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isSubmittingSingle
                    ? 'Checking link…'
                    : parsed.links.length > 1
                      ? `Queue ${parsed.links.length} Links as ${activeFormat.shortLabel}`
                      : `Convert to ${activeFormat.shortLabel}`}
                </span>
              </button>

              {parsed.links.length === 1 && (
                <button
                  type="button"
                  onClick={() => void handleInspectClick()}
                  disabled={isInspecting || isSubmittingSingle}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-[#C7CDD6] bg-white px-3.5 text-[13px] font-medium text-[#14171C] whitespace-nowrap shrink-0 transition-colors hover:bg-[#F5F6F7] disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
                >
                  {isInspecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isInspecting ? 'Inspecting…' : 'Inspect'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onBrowseFiles}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-[#DDE1E6] bg-[#F5F6F7] px-3.5 text-[13px] font-medium text-[#14171C] whitespace-nowrap shrink-0 transition-colors hover:bg-[#E9ECEF] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Upload files</span>
              </button>
            </div>
          </div>

          <p className="mt-2.5 text-[12px] text-[#5A6472] tabular-nums">
            Target: <span className="font-medium text-[#14171C]">{activeFormat.shortLabel}</span>
            {' · '}
            <span>{activePreset.label}</span>
            {options.sampleRate && ` · ${(options.sampleRate / 1000).toFixed(1)} kHz`}
            {options.channels === 1 && ' · Mono'}
            {options.channels === 2 && ' · Stereo'}
            {options.normalize && ' · Normalized -14 LUFS'}
            {' · '}
            <span>Ctrl/⌘+Enter to queue</span>
          </p>

          {inspectError && (
            <div role="alert" className="mt-4 border-t border-[#F0D5D2] pt-3 text-[13px] text-[#B42318]">
              {inspectError}
            </div>
          )}

          {/* Multi-track RSS / page picker */}
          {inspection && inspection.status === 'multi' && (
            <TrackPickerDrawer
              inspection={inspection}
              formatLabel={activeFormat.shortLabel}
              onQueueSelected={(tracks, parent) => {
                onQueueDiscoveredTracks(tracks, parent);
                setInspection(null);
                setLinkInput('');
              }}
              onClose={() => setInspection(null)}
            />
          )}

          {/* Single link inspection summary card */}
          {inspection && inspection.status !== 'multi' && (
            <div className="mt-4 rounded-lg border border-[#DDE1E6] bg-[#FAFBFB] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3 min-w-0">
                  {inspection.artworkUrl && !inspectArtError ? (
                    <img
                      src={inspection.artworkUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setInspectArtError(true)}
                      className="h-12 w-12 shrink-0 rounded object-cover border border-[#DDE1E6]"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-[#DDE1E6] bg-white text-[#5A6472]">
                      <Music2 className="h-4 w-4" aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold text-[#14171C]">
                      {inspection.title}
                    </div>
                    <p className="text-[12px] text-[#5A6472]">
                      {[inspection.artist, inspection.album, inspection.platform].filter(Boolean).join(' · ')}
                    </p>
                    <p
                      className={`mt-1 text-[12px] ${
                        inspection.status === 'metadata_only' || inspection.status === 'preview'
                          ? 'text-[#B45309]'
                          : 'text-[#15803D]'
                      }`}
                    >
                      {inspection.sourceNote}
                    </p>
                    {inspection.message && (
                      <p className="mt-1 text-[12px] text-[#4B5563]">{inspection.message}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {inspection.status === 'metadata_only' ? (
                    <>
                      {inspectExternalHref && (
                        <a
                          href={inspectExternalHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#14171C] hover:bg-[#F5F6F7]"
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          <span>Open link</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onAddMetadataOnlyItem(inspection);
                          setInspection(null);
                          setLinkInput('');
                        }}
                        className="inline-flex h-8 items-center rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] font-medium text-[#14171C] hover:bg-[#F5F6F7] cursor-pointer"
                      >
                        Save card
                      </button>
                      <button
                        type="button"
                        onClick={() => onRecordFromInspect(inspection.title)}
                        className="inline-flex h-8 items-center gap-1 rounded-md bg-[#C73A12] px-2.5 text-[12px] font-medium text-white hover:bg-[#A82F0D] cursor-pointer"
                      >
                        <Mic className="h-3 w-3" aria-hidden="true" />
                        <span>Record tab</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onQueueInspectedLink(inspection);
                        setInspection(null);
                        setLinkInput('');
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#C73A12] px-3 text-[12px] font-medium text-white hover:bg-[#A82F0D] cursor-pointer"
                    >
                      <ArrowDownToLine className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {inspection.status === 'preview'
                          ? `Convert 30s preview (${activeFormat.shortLabel})`
                          : `Queue as ${activeFormat.shortLabel}`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Random live example links refreshed on every visit */}
          <div className="mt-5 border-t border-[#EEF0F3] pt-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#4B5563]">
                Random example links (click to load into the box)
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleFillRandomBatch}
                  className="text-[12px] font-medium text-[#4B5563] whitespace-nowrap hover:text-[#14171C] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
                >
                  Fill 3-link batch
                </button>
                <button
                  type="button"
                  onClick={handleShuffleExamples}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#C73A12] whitespace-nowrap hover:text-[#A82F0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2" data-testid="random-examples">
              {exampleLinks.map((example) => (
                <button
                  key={example.id}
                  type="button"
                  onClick={() => handleUseExample(example.url)}
                  className="group flex items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-[#F5F6F7] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#C73A12]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-[#14171C] group-hover:text-[#C73A12]">
                      {example.title}
                    </span>
                    <span className="block font-mono text-[11px] text-[#5A6472]">
                      {example.kindLabel} · {example.platform}
                    </span>
                  </span>
                  <span className="text-[12px] font-medium text-[#5A6472] whitespace-nowrap shrink-0 group-hover:text-[#C73A12]">
                    Use
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Built-in real studio reference clips */}
          <div className="mt-4 border-t border-[#EEF0F3] pt-4">
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <span className="text-[12px] font-medium text-[#4B5563]">
                Studio reference links (real audio synthesized for instant batch testing)
              </span>
              <button
                type="button"
                onClick={() => onQueueSamples(SAMPLE_CLIPS)}
                className="text-[12px] font-semibold text-[#C73A12] whitespace-nowrap shrink-0 hover:text-[#A82F0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
              >
                Queue all 4
              </button>
            </div>

            <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              {SAMPLE_CLIPS.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => onQueueSamples([clip])}
                  className="group flex items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-[#F5F6F7] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#C73A12]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-[#14171C] group-hover:text-[#C73A12]">
                      {clip.title}
                    </span>
                    <span className="block font-mono text-[11px] text-[#5A6472] tabular-nums">
                      {clip.sourceFormat} · {formatDuration(clip.durationSec)} · {clip.bpm} BPM
                    </span>
                  </span>
                  <span className="text-[12px] font-medium text-[#5A6472] whitespace-nowrap shrink-0 group-hover:text-[#C73A12]">
                    + Queue
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Mode 2: Record Audio */}
      {mode === 'record' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[#EEF0F3] pb-4">
            {renderFormatSelect('record-format-select')}
            <p className="text-[12px] text-[#5A6472] tabular-nums sm:text-right">
              Target: <span className="font-medium text-[#14171C]">{activeFormat.shortLabel}</span> · {activePreset.label}
            </p>
          </div>

          <AudioRecorderPanel
            formatLabel={activeFormat.shortLabel}
            prefillTitle={prefillRecordTitle}
            preferredSource={preferredRecordSource}
            onSubmitRecording={onSubmitRecording}
          />
        </div>
      )}

      {/* Mode 3: Video / Files extractor */}
      {mode === 'files' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            {renderFormatSelect('files-format-select')}
            <p className="text-[12px] text-[#5A6472] tabular-nums sm:text-right">
              Extracts audio track from video files or converts local audio up to 100 MB
            </p>
          </div>

          <input
            ref={localDropInputRef}
            type="file"
            multiple
            accept="audio/*,video/*,.mp3,.wav,.flac,.m4a,.ogg,.opus,.aac,.aiff,.mp4,.webm,.mov,.mkv,.avi,.m4v"
            className="sr-only"
            aria-label="Select local audio or video files"
            onChange={(e) => {
              const files = e.target.files ? Array.from(e.target.files).filter(isSupportedMediaFile) : [];
              if (files.length > 0) {
                setStagedFiles((prev) => [...prev, ...files]);
                setInputError(null);
              }
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => localDropInputRef.current?.click()}
            className={`flex w-full flex-col items-center justify-center rounded-lg border border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#C73A12] bg-[#F9EFEA]/50'
                : 'border-[#C7CDD6] bg-[#FAFBFB] hover:border-[#8D97A5] hover:bg-[#F5F6F7]'
            }`}
          >
            <Upload className="h-5 w-5 text-[#4B5563]" aria-hidden="true" />
            <span className="mt-2 text-[14px] font-semibold text-[#14171C]">
              Drop audio or video files here, or click to browse
            </span>
            <span className="mt-1 font-mono text-[12px] text-[#5A6472]">
              Video: .mp4 · .mov · .webm · .mkv · .avi · .m4v &nbsp;|&nbsp; Audio: .mp3 · .wav · .flac · .m4a · .ogg · .opus
            </span>
          </button>

          {inputError && (
            <p role="alert" className="text-[13px] text-[#B42318]">
              {inputError}
            </p>
          )}

          {stagedFiles.length > 0 && (
            <div className="space-y-3">
              <ul className="divide-y divide-[#EEF0F3] rounded-md border border-[#DDE1E6] bg-white">
                {stagedFiles.map((file, index) => (
                  <li
                    key={`${file.name}-${file.size}-${index}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-[#14171C]">
                        {file.name}
                      </div>
                      <div className="font-mono text-[11px] text-[#5A6472] tabular-nums">
                        {isVideoFile(file) ? `Video → ${activeFormat.shortLabel} audio` : 'Audio file'} · {formatBytes(file.size)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStagedFiles((prev) => prev.filter((_, i) => i !== index))}
                      aria-label={`Remove ${file.name}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#667080] hover:bg-[#FEECEC] hover:text-[#B42318] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStagedFiles([])}
                  className="h-9 rounded-md border border-[#C7CDD6] bg-white px-3.5 text-[12px] font-medium text-[#4B5563] hover:bg-[#F5F6F7] cursor-pointer"
                >
                  Clear list
                </button>
                <button
                  type="button"
                  onClick={handleQueueStagedFiles}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#C73A12] px-4 text-[12px] font-medium text-white hover:bg-[#A82F0D] cursor-pointer"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Convert {stagedFiles.length} file{stagedFiles.length === 1 ? '' : 's'} to {activeFormat.shortLabel}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

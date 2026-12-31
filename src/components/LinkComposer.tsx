import { useMemo, useState, type DragEvent } from 'react';
import { ArrowDownToLine, ChevronDown, Loader2, Search, Upload } from 'lucide-react';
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
import type { ProbeMetadata } from '../types/audio';

interface LinkComposerProps {
  options: ConversionOptions;
  onFormatChange: (format: AudioFormatId) => void;
  onQueueUrls: (urls: string[]) => void;
  onQueueFiles: (files: File[]) => void;
  onQueueSamples: (samples: SampleClip[]) => void;
  onBrowseFiles: () => void;
}

export function LinkComposer({
  options,
  onFormatChange,
  onQueueUrls,
  onQueueFiles,
  onQueueSamples,
  onBrowseFiles,
}: LinkComposerProps) {
  const [linkInput, setLinkInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProbing, setIsProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeMetadata | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  const parsed = useMemo(() => parseBatchLinks(linkInput), [linkInput]);
  const activeFormat = FORMAT_BY_ID[options.format];
  const activePreset = resolveQualityPreset(options.format, options.qualityId);

  const handleSubmit = () => {
    setProbeError(null);
    if (!linkInput.trim()) {
      setInputError('Paste at least one direct online audio or media link (one per line).');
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
        `Skipped ${parsed.invalidLines.length} invalid line${parsed.invalidLines.length === 1 ? '' : 's'} — queued ${parsed.links.length} valid link${parsed.links.length === 1 ? '' : 's'}.`,
      );
    } else {
      setInputError(null);
    }
    setProbeResult(null);
    onQueueUrls(parsed.links);
    setLinkInput(parsed.invalidLines.join('\n'));
  };

  const handleProbe = async () => {
    if (parsed.links.length !== 1) return;
    setIsProbing(true);
    setProbeError(null);
    setProbeResult(null);
    try {
      const res = await fetch('/api/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: parsed.links[0] }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProbeError(data?.error || 'Could not inspect that link.');
      } else {
        setProbeResult(data as ProbeMetadata);
      }
    } catch {
      setProbeError('Network error while inspecting link.');
    } finally {
      setIsProbing(false);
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
    const files = Array.from(e.dataTransfer.files).filter(
      (f) => f.type.startsWith('audio/') || f.type.startsWith('video/') || /\.(mp3|wav|flac|m4a|ogg|opus|aac|aiff|mp4|webm|mov|mkv)$/i.test(f.name),
    );
    if (files.length > 0) {
      setInputError(null);
      onQueueFiles(files);
    } else {
      setInputError('Please drop audio or video files (.mp3, .wav, .flac, .m4a, .ogg, .opus, .mp4, .webm).');
    }
  };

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
      <div className="mb-4 flex flex-col gap-1">
        <h1
          id="composer-heading"
          className="font-display text-[22px] sm:text-[26px] font-bold tracking-[-0.025em] text-[#14171C] leading-tight"
        >
          Convert online links &amp; audio files
        </h1>
        <p className="text-[14px] text-[#4B5563]">
          Paste one or multiple direct media links (one per line), choose your output format, and queue them all for fast conversion.
        </p>
      </div>

      {/* Multi-line batch URL textarea */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="batch-url-input" className="text-[13px] font-medium text-[#14171C]">
            Online media links
          </label>
          <span className="font-mono text-[12px] text-[#5A6472] tabular-nums">
            {parsed.links.length > 0
              ? `${parsed.links.length} link${parsed.links.length === 1 ? '' : 's'} detected`
              : 'Single or batch URLs'}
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
            if (probeError) setProbeError(null);
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder={'https://example.com/track-one.wav\nhttps://example.com/episode.m4a'}
          className="min-h-[96px] w-full resize-y rounded-md border border-[#C7CDD6] bg-[#FAFBFB] px-3.5 py-2.5 font-mono text-[13px] leading-relaxed text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
        />

        {inputError && (
          <p role="alert" className="text-[13px] text-[#B42318]">
            {inputError}
          </p>
        )}
      </div>

      {/* Prominent output format dropdown + primary action row */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1 min-w-0 sm:max-w-[240px]">
          <label htmlFor="quick-format-select" className="mb-1.5 block text-[12px] font-medium text-[#4B5563]">
            Output format
          </label>
          <div className="relative">
            <select
              id="quick-format-select"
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

        <div className="flex flex-wrap items-center gap-2 sm:flex-1">
          <button
            type="button"
            onClick={handleSubmit}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#C73A12] px-4 text-[13px] font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#A82F0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
          >
            <ArrowDownToLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {parsed.links.length > 1
                ? `Queue ${parsed.links.length} Links as ${activeFormat.shortLabel}`
                : `Convert to ${activeFormat.shortLabel}`}
            </span>
          </button>

          {parsed.links.length === 1 && (
            <button
              type="button"
              onClick={handleProbe}
              disabled={isProbing}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-[#C7CDD6] bg-white px-3.5 text-[13px] font-medium text-[#14171C] whitespace-nowrap shrink-0 transition-colors hover:bg-[#F5F6F7] disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
            >
              {isProbing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isProbing ? 'Inspecting…' : 'Inspect'}</span>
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

      {/* Active preset summary line */}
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

      {/* Probe inspection result */}
      {probeError && (
        <div role="alert" className="mt-4 border-t border-[#F0D5D2] pt-3 text-[13px] text-[#B42318]">
          {probeError}
        </div>
      )}

      {probeResult && (
        <div className="mt-4 border-t border-[#DDE1E6] pt-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-[#14171C]">{probeResult.title}</span>
            <span className="font-mono text-[12px] text-[#4B5563] tabular-nums">
              {[
                probeResult.sourceCodec?.toUpperCase(),
                probeResult.sourceBitrateKbps ? `${probeResult.sourceBitrateKbps} kbps` : null,
                probeResult.sampleRate ? `${(probeResult.sampleRate / 1000).toFixed(1)} kHz` : null,
                probeResult.channels === 2 ? 'Stereo' : probeResult.channels === 1 ? 'Mono' : null,
                formatDuration(probeResult.durationSec),
                formatBytes(probeResult.sizeBytes),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>
      )}

      {/* Built-in real studio reference clips for instant batch testing */}
      <div className="mt-5 border-t border-[#EEF0F3] pt-4">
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
    </section>
  );
}

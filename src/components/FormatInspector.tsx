import { ChevronDown, RotateCcw } from 'lucide-react';
import {
  AUDIO_FORMATS,
  CHANNEL_OPTIONS,
  DEFAULT_CONVERSION_OPTIONS,
  FORMAT_BY_ID,
  SAMPLE_RATE_OPTIONS,
  parseTimecode,
  type AudioFormatId,
  type ConversionOptions,
} from '../shared/formats';

interface FormatInspectorProps {
  options: ConversionOptions;
  onChange: (next: ConversionOptions) => void;
  onFormatChange: (format: AudioFormatId) => void;
}

export function FormatInspector({ options, onChange, onFormatChange }: FormatInspectorProps) {
  const spec = FORMAT_BY_ID[options.format];
  const startSec = parseTimecode(options.trimStart);
  const endSec = parseTimecode(options.trimEnd);
  const trimError = Number.isNaN(startSec)
    ? 'Start must be MM:SS or seconds.'
    : Number.isNaN(endSec)
      ? 'End must be MM:SS or seconds.'
      : startSec !== null && endSec !== null && endSec <= startSec
        ? 'End must be greater than start.'
        : null;

  const update = <K extends keyof ConversionOptions>(key: K, value: ConversionOptions[K]) => {
    onChange({ ...options, [key]: value });
  };

  const resetDefaults = () => {
    onChange({ ...DEFAULT_CONVERSION_OPTIONS });
  };

  return (
    <aside
      aria-label="Output format and encoding settings"
      className="rounded-lg border border-[#DDE1E6] bg-white p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="font-display text-[15px] font-semibold text-[#14171C]">
          Encoding Settings
        </h2>
        <button
          type="button"
          onClick={resetDefaults}
          className="inline-flex items-center gap-1 text-[12px] font-medium text-[#5A6472] whitespace-nowrap shrink-0 hover:text-[#14171C] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      <div className="space-y-4">
        {/* Format dropdown */}
        <div>
          <label htmlFor="inspector-format" className="mb-1.5 block text-[12px] font-medium text-[#4B5563]">
            Audio format
          </label>
          <div className="relative">
            <select
              id="inspector-format"
              value={options.format}
              onChange={(e) => onFormatChange(e.target.value as AudioFormatId)}
              className="h-9.5 w-full appearance-none rounded-md border border-[#C7CDD6] bg-white pl-3 pr-8 text-[13px] font-medium text-[#14171C] hover:border-[#8D97A5] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15 cursor-pointer"
            >
              {AUDIO_FORMATS.map((fmt) => (
                <option key={fmt.id} value={fmt.id}>
                  {fmt.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#5A6472]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-[12px] leading-snug text-[#5A6472]">
            {spec.summary} <span className="font-mono tabular-nums">({spec.typicalSizePerMinMb})</span>
          </p>
        </div>

        {/* Quality / Bitrate */}
        <div>
          <label htmlFor="inspector-quality" className="mb-1.5 block text-[12px] font-medium text-[#4B5563]">
            {spec.lossless ? 'Compression preset' : 'Bitrate / quality'}
          </label>
          <div className="relative">
            <select
              id="inspector-quality"
              value={options.qualityId}
              onChange={(e) => update('qualityId', e.target.value)}
              className="h-9.5 w-full appearance-none rounded-md border border-[#C7CDD6] bg-white pl-3 pr-8 text-[13px] text-[#14171C] hover:border-[#8D97A5] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15 cursor-pointer"
            >
              {spec.qualityPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label} — {preset.description}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#5A6472]" aria-hidden="true" />
          </div>
        </div>

        {/* Sample rate & channels side by side */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="inspector-samplerate" className="mb-1.5 block text-[12px] font-medium text-[#4B5563]">
              Sample rate
            </label>
            <div className="relative">
              <select
                id="inspector-samplerate"
                value={options.format === 'opus' ? '48000' : options.sampleRate ? String(options.sampleRate) : ''}
                disabled={options.format === 'opus'}
                onChange={(e) => update('sampleRate', e.target.value ? Number.parseInt(e.target.value, 10) : null)}
                className="h-9.5 w-full appearance-none rounded-md border border-[#C7CDD6] bg-white pl-2.5 pr-7 text-[12px] text-[#14171C] disabled:bg-[#F5F6F7] disabled:text-[#667080] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15 cursor-pointer"
              >
                {SAMPLE_RATE_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value ? String(opt.value) : ''}>
                    {opt.value ? `${(opt.value / 1000).toFixed(opt.value === 44100 || opt.value === 22050 ? 1 : 0)} kHz` : 'Original'}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-[#5A6472]" aria-hidden="true" />
            </div>
          </div>

          <div>
            <label htmlFor="inspector-channels" className="mb-1.5 block text-[12px] font-medium text-[#4B5563]">
              Channels
            </label>
            <div className="relative">
              <select
                id="inspector-channels"
                value={options.channels ? String(options.channels) : ''}
                onChange={(e) => update('channels', e.target.value ? Number.parseInt(e.target.value, 10) : null)}
                className="h-9.5 w-full appearance-none rounded-md border border-[#C7CDD6] bg-white pl-2.5 pr-7 text-[12px] text-[#14171C] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15 cursor-pointer"
              >
                {CHANNEL_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value ? String(opt.value) : ''}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-[#5A6472]" aria-hidden="true" />
            </div>
          </div>
        </div>

        {/* Loudness normalize */}
        <div className="border-t border-[#EEF0F3] pt-3.5">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={options.normalize}
              onChange={(e) => update('normalize', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#C7CDD6] accent-[#C73A12] cursor-pointer"
            />
            <span>
              <span className="block text-[13px] font-medium text-[#14171C]">Normalize loudness</span>
              <span className="block text-[12px] text-[#5A6472]">EBU R128 target at -14 LUFS</span>
            </span>
          </label>
        </div>

        {/* Optional trim */}
        <div className="border-t border-[#EEF0F3] pt-3.5">
          <span className="mb-2 block text-[12px] font-medium text-[#4B5563]">
            Trim range <span className="font-normal text-[#667080]">(optional)</span>
          </span>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="trim-start" className="sr-only">Trim start time</label>
              <input
                id="trim-start"
                type="text"
                value={options.trimStart}
                onChange={(e) => update('trimStart', e.target.value)}
                placeholder="Start (0:00)"
                className="h-9 w-full rounded-md border border-[#C7CDD6] bg-white px-2.5 font-mono text-[12px] text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
              />
            </div>
            <div>
              <label htmlFor="trim-end" className="sr-only">Trim end time</label>
              <input
                id="trim-end"
                type="text"
                value={options.trimEnd}
                onChange={(e) => update('trimEnd', e.target.value)}
                placeholder="End (0:10)"
                className="h-9 w-full rounded-md border border-[#C7CDD6] bg-white px-2.5 font-mono text-[12px] text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
              />
            </div>
          </div>
          {trimError && (
            <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
              {trimError}
            </p>
          )}
        </div>

        {/* Metadata tags */}
        <div className="border-t border-[#EEF0F3] pt-3.5 space-y-2.5">
          <span className="block text-[12px] font-medium text-[#4B5563]">
            Metadata tags <span className="font-normal text-[#667080]">(embedded in output)</span>
          </span>
          <div>
            <label htmlFor="meta-title" className="sr-only">Track title</label>
            <input
              id="meta-title"
              type="text"
              value={options.title}
              onChange={(e) => update('title', e.target.value)}
              placeholder="Title override (optional)"
              className="h-9 w-full rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="meta-artist" className="sr-only">Artist</label>
              <input
                id="meta-artist"
                type="text"
                value={options.artist}
                onChange={(e) => update('artist', e.target.value)}
                placeholder="Artist"
                className="h-9 w-full rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
              />
            </div>
            <div>
              <label htmlFor="meta-album" className="sr-only">Album</label>
              <input
                id="meta-album"
                type="text"
                value={options.album}
                onChange={(e) => update('album', e.target.value)}
                placeholder="Album"
                className="h-9 w-full rounded-md border border-[#C7CDD6] bg-white px-2.5 text-[12px] text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
              />
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

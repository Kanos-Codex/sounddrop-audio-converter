import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, Volume2, X } from 'lucide-react';
import { formatDuration } from '../shared/formats';

export interface ActivePreviewTrack {
  id: string;
  title: string;
  meta: string;
  streamUrl: string;
  downloadUrl: string | null;
  filename: string;
}

interface WaveformPlayerProps {
  track: ActivePreviewTrack | null;
  onClose: () => void;
}

const BAR_COUNT = 64;

function generateFallbackBars(seed: string): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    hash = Math.imul(hash ^ i, 1664525) + 1013904223;
    const norm = ((hash >>> 0) % 1000) / 1000;
    bars.push(0.22 + norm * 0.7);
  }
  return bars;
}

export function WaveformPlayer({ track, onClose }: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [bars, setBars] = useState<number[]>([]);
  const [audioError, setAudioError] = useState<string | null>(null);

  useEffect(() => {
    if (!track) return;
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setAudioError(null);
    setBars(generateFallbackBars(track.id));

    let cancelled = false;
    const decodeWaveform = async () => {
      try {
        const res = await fetch(track.streamUrl);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(buf);
        const channel = decoded.getChannelData(0);
        const step = Math.max(1, Math.floor(channel.length / BAR_COUNT));
        const nextBars: number[] = [];
        let maxPeak = 0.01;
        for (let i = 0; i < BAR_COUNT; i++) {
          let peak = 0;
          const start = i * step;
          const end = Math.min(channel.length, start + step);
          for (let j = start; j < end; j += Math.max(1, Math.floor(step / 64))) {
            const abs = Math.abs(channel[j]);
            if (abs > peak) peak = abs;
          }
          if (peak > maxPeak) maxPeak = peak;
          nextBars.push(peak);
        }
        await ctx.close();
        if (!cancelled) {
          setBars(nextBars.map((p) => Math.max(0.14, p / maxPeak)));
        }
      } catch {
        // Fallback waveform remains active
      }
    };
    void decodeWaveform();

    const el = audioRef.current;
    if (el) {
      el.currentTime = 0;
      el.volume = volume;
      void el.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, track?.streamUrl]);

  if (!track) return null;

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(() => setIsPlaying(true)).catch(() => setAudioError('Unable to play this file in browser.'));
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    el.currentTime = clamped * duration;
    setCurrentTime(el.currentTime);
  };

  const handleVolumeChange = (next: number) => {
    setVolume(next);
    if (audioRef.current) {
      audioRef.current.volume = next;
    }
  };

  return (
    <section
      aria-label={`Audio preview player: ${track.title}`}
      className="rounded-lg border border-[#14171C] bg-[#14171C] px-4 py-3.5 text-white"
    >
      <audio
        ref={audioRef}
        src={track.streamUrl}
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onError={() => setAudioError('Browser could not decode this format for live preview. Use Download to save the file.')}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3 min-w-0 sm:w-[220px]">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#C73A12] text-white transition-colors hover:bg-[#DF481E] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
          </button>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-white">{track.title}</p>
            <p className="truncate font-mono text-[11px] text-[#A4ADB9] tabular-nums">{track.meta}</p>
          </div>
        </div>

        {/* Interactive waveform scrubber */}
        <div className="flex flex-1 items-center gap-3 min-w-0">
          <span className="font-mono text-[11px] text-[#A4ADB9] tabular-nums w-10 text-right shrink-0">
            {formatDuration(currentTime)}
          </span>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Seek playback position"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              handleSeek((e.clientX - rect.left) / rect.width);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') handleSeek((currentTime + 2) / Math.max(1, duration));
              if (e.key === 'ArrowLeft') handleSeek((currentTime - 2) / Math.max(1, duration));
            }}
            className="flex h-9 flex-1 items-center gap-[2px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
          >
            {bars.map((height, idx) => {
              const played = idx / BAR_COUNT <= progress;
              return (
                <span
                  key={idx}
                  className={`flex-1 rounded-[1px] transition-colors ${
                    played ? 'bg-[#E15B34]' : 'bg-[#3C434F]'
                  }`}
                  style={{ height: `${Math.round(height * 100)}%` }}
                />
              );
            })}
          </div>
          <span className="font-mono text-[11px] text-[#A4ADB9] tabular-nums w-10 shrink-0">
            {formatDuration(duration)}
          </span>
        </div>

        <div className="flex items-center justify-end gap-3 shrink-0">
          <div className="hidden md:flex items-center gap-1.5">
            <Volume2 className="h-3.5 w-3.5 text-[#A4ADB9]" aria-hidden="true" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              aria-label="Preview volume"
              onChange={(e) => handleVolumeChange(Number.parseFloat(e.target.value))}
              className="studio-slider w-16"
            />
          </div>
          {track.downloadUrl && (
            <a
              href={track.downloadUrl}
              download={track.filename}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-3 py-1.5 text-[12px] font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-white/20"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview player"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#A4ADB9] hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {audioError && (
        <p className="mt-2 text-[12px] text-[#FCA5A5]">{audioError}</p>
      )}
    </section>
  );
}

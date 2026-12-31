import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Mic, Monitor, Pause, Play, Square, Trash2 } from 'lucide-react';
import { formatDuration } from '../shared/formats';

export type RecorderSource = 'mic' | 'tab';

interface AudioRecorderPanelProps {
  formatLabel: string;
  prefillTitle?: string;
  preferredSource?: RecorderSource;
  onSubmitRecording: (blob: Blob, filename: string, title: string) => void;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function extensionForMime(mime: string): string {
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mp4')) return 'm4a';
  return 'webm';
}

export function AudioRecorderPanel({
  formatLabel,
  prefillTitle,
  preferredSource,
  onSubmitRecording,
}: AudioRecorderPanelProps) {
  const [source, setSource] = useState<RecorderSource>(preferredSource ?? 'mic');
  const [trackTitle, setTrackTitle] = useState(prefillTitle ?? '');
  const [status, setStatus] = useState<'idle' | 'recording' | 'paused' | 'ready'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState('audio/webm');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);

  useEffect(() => {
    if (prefillTitle) {
      setTrackTitle(prefillTitle);
    }
  }, [prefillTitle]);

  useEffect(() => {
    if (preferredSource && status === 'idle') {
      setSource(preferredSource);
    }
  }, [preferredSource, status]);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopMeter();
      clearTimer();
      stopTracks();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl, stopMeter, clearTimer, stopTracks]);

  const startMeter = useCallback((stream: MediaStream) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    try {
      const audioCtx = new AudioContext();
      const sourceNode = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      sourceNode.connect(analyser);
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;

      const bins = new Uint8Array(analyser.frequencyBinCount);
      const draw = () => {
        if (!analyserRef.current || !canvasRef.current) return;
        const w = canvas.width;
        const h = canvas.height;
        ctx2d.clearRect(0, 0, w, h);

        analyserRef.current.getByteFrequencyData(bins);
        const barCount = 36;
        const step = Math.max(1, Math.floor(bins.length / barCount));
        const gap = 3;
        const barWidth = Math.max(2, (w - gap * (barCount - 1)) / barCount);

        for (let i = 0; i < barCount; i++) {
          const val = prefersReduced ? 0.25 : bins[i * step] / 255;
          const barHeight = Math.max(4, Math.round(val * (h - 6)));
          const x = i * (barWidth + gap);
          const y = Math.round((h - barHeight) / 2);
          ctx2d.fillStyle = val > 0.65 ? '#C73A12' : val > 0.2 ? '#4B5563' : '#C7CDD6';
          ctx2d.fillRect(x, y, barWidth, barHeight);
        }

        if (!prefersReduced) {
          rafRef.current = window.requestAnimationFrame(draw);
        }
      };
      draw();
    } catch {
      // Visualizer is optional; recording proceeds without it.
    }
  }, []);

  const drawIdleMeter = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx2d.clearRect(0, 0, w, h);
    const barCount = 36;
    const gap = 3;
    const barWidth = Math.max(2, (w - gap * (barCount - 1)) / barCount);
    ctx2d.fillStyle = '#E1E5EB';
    for (let i = 0; i < barCount; i++) {
      const x = i * (barWidth + gap);
      ctx2d.fillRect(x, Math.round(h / 2 - 2), barWidth, 4);
    }
  }, []);

  useEffect(() => {
    if (status === 'idle') {
      drawIdleMeter();
    }
  }, [status, drawIdleMeter]);

  const startTimer = useCallback(() => {
    clearTimer();
    startedAtRef.current = Date.now();
    timerRef.current = window.setInterval(() => {
      const totalMs = accumulatedMsRef.current + (Date.now() - startedAtRef.current);
      setElapsedSec(totalMs / 1000);
    }, 100);
  }, [clearTimer]);

  const handleStart = async () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
      setError('Audio recording is not supported in this browser. Try Chrome, Edge, or Firefox.');
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setRecordedBlob(null);
    chunksRef.current = [];
    accumulatedMsRef.current = 0;
    setElapsedSec(0);

    try {
      let captureStream: MediaStream;
      if (source === 'tab') {
        if (!navigator.mediaDevices.getDisplayMedia) {
          setError('Browser tab audio capture is not supported in this browser. Switch to Microphone or upload a file.');
          return;
        }
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        const audioTracks = displayStream.getAudioTracks();
        // Stop video immediately — we only need the audio track.
        for (const vTrack of displayStream.getVideoTracks()) {
          vTrack.stop();
        }
        if (audioTracks.length === 0) {
          setError('No audio track was shared. Re-start capture and enable "Share tab audio" in the browser prompt.');
          return;
        }
        captureStream = new MediaStream(audioTracks);
      } else {
        captureStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      streamRef.current = captureStream;
      const mimeType = pickRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(captureStream, { mimeType })
        : new MediaRecorder(captureStream);

      const activeMime = recorder.mimeType || mimeType || 'audio/webm';
      setRecordedMime(activeMime);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stopMeter();
        clearTimer();
        stopTracks();
        const blob = new Blob(chunksRef.current, { type: activeMime });
        if (blob.size > 0) {
          setRecordedBlob(blob);
          setPreviewUrl(URL.createObjectURL(blob));
          setStatus('ready');
        } else {
          setStatus('idle');
          setError('No audio data was captured.');
        }
      };

      // If the user clicks "Stop sharing" in the browser chrome, finalize cleanly.
      const primaryTrack = captureStream.getAudioTracks()[0];
      if (primaryTrack) {
        primaryTrack.addEventListener('ended', () => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        });
      }

      recorderRef.current = recorder;
      recorder.start(250);
      setStatus('recording');
      startMeter(captureStream);
      startTimer();
    } catch (err) {
      stopMeter();
      clearTimer();
      stopTracks();
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? source === 'tab'
            ? 'Tab audio capture was cancelled or blocked by the browser.'
            : 'Microphone permission was denied. Allow microphone access and try again.'
          : err instanceof Error
            ? err.message
            : 'Could not start audio capture.';
      setError(msg);
      setStatus('idle');
    }
  };

  const handlePauseResume = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (status === 'recording' && recorder.state === 'recording') {
      recorder.pause();
      accumulatedMsRef.current += Date.now() - startedAtRef.current;
      clearTimer();
      setStatus('paused');
    } else if (status === 'paused' && recorder.state === 'paused') {
      recorder.resume();
      startTimer();
      setStatus('recording');
    }
  };

  const handleStop = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    if (status === 'recording') {
      accumulatedMsRef.current += Date.now() - startedAtRef.current;
      setElapsedSec(accumulatedMsRef.current / 1000);
    }
    recorder.stop();
  };

  const handleDiscard = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setRecordedBlob(null);
    chunksRef.current = [];
    accumulatedMsRef.current = 0;
    setElapsedSec(0);
    setError(null);
    setStatus('idle');
  };

  const handleQueue = () => {
    if (!recordedBlob) return;
    const ext = extensionForMime(recordedMime);
    const cleanTitle = trackTitle.trim() || `${source === 'tab' ? 'Tab capture' : 'Microphone recording'} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const safeSlug = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'recording';
    onSubmitRecording(recordedBlob, `${safeSlug}.${ext}`, cleanTitle);
    handleDiscard();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="inline-flex rounded-md border border-[#DDE1E6] bg-[#F5F6F7] p-0.5 self-start"
          role="group"
          aria-label="Recording input source"
        >
          <button
            type="button"
            disabled={status === 'recording' || status === 'paused'}
            onClick={() => setSource('mic')}
            className={`inline-flex h-8 items-center gap-1.5 rounded px-3 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60 ${
              source === 'mic'
                ? 'bg-white text-[#14171C] shadow-sm'
                : 'text-[#4B5563] hover:text-[#14171C]'
            }`}
          >
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Microphone</span>
          </button>
          <button
            type="button"
            disabled={status === 'recording' || status === 'paused'}
            onClick={() => setSource('tab')}
            className={`inline-flex h-8 items-center gap-1.5 rounded px-3 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60 ${
              source === 'tab'
                ? 'bg-white text-[#14171C] shadow-sm'
                : 'text-[#4B5563] hover:text-[#14171C]'
            }`}
          >
            <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tab Audio</span>
          </button>
        </div>

        <span className="font-mono text-[13px] font-medium text-[#14171C] tabular-nums">
          {status === 'recording' && (
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-[#C73A12] align-middle" aria-hidden="true" />
          )}
          {formatDuration(elapsedSec)}
          {status === 'paused' ? ' · Paused' : status === 'recording' ? ' · Recording' : status === 'ready' ? ' · Ready' : ' · Ready to capture'}
        </span>
      </div>

      {/* Track title input */}
      <div>
        <label htmlFor="recorder-title-input" className="mb-1 block text-[12px] font-medium text-[#4B5563]">
          Recording title
        </label>
        <input
          id="recorder-title-input"
          type="text"
          value={trackTitle}
          onChange={(e) => setTrackTitle(e.target.value)}
          placeholder={source === 'tab' ? 'e.g. Live stream excerpt' : 'e.g. Voice memo'}
          className="h-9 w-full rounded-md border border-[#C7CDD6] bg-[#FAFBFB] px-3 text-[13px] text-[#14171C] placeholder:text-[#7A8494] focus:border-[#C73A12] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C73A12]/15"
        />
      </div>

      {/* Live level meter */}
      <div className="rounded-md border border-[#DDE1E6] bg-[#FAFBFB] px-3 py-3">
        <canvas
          ref={canvasRef}
          width={520}
          height={44}
          className="h-[44px] w-full"
          aria-label="Live audio input level meter"
        />
        <p className="mt-1.5 text-[12px] text-[#5A6472]">
          {source === 'tab'
            ? 'Choose a browser tab playing audio and make sure "Share tab audio" is checked.'
            : 'Captures directly from your microphone inside this browser, then converts via FFmpeg.'}
        </p>
      </div>

      {error && (
        <p role="alert" className="text-[13px] text-[#B42318]">
          {error}
        </p>
      )}

      {/* Playback preview when ready */}
      {status === 'ready' && previewUrl && (
        <div className="rounded-md border border-[#DDE1E6] bg-white p-3">
          <audio controls src={previewUrl} className="w-full h-9" />
        </div>
      )}

      {/* Recorder controls */}
      <div className="flex flex-wrap items-center gap-2">
        {status === 'idle' && (
          <button
            type="button"
            onClick={() => void handleStart()}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-[#C73A12] px-4 text-[13px] font-medium text-white whitespace-nowrap transition-colors hover:bg-[#A82F0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            <span>Start {source === 'tab' ? 'Tab Capture' : 'Recording'}</span>
          </button>
        )}

        {(status === 'recording' || status === 'paused') && (
          <>
            <button
              type="button"
              onClick={handlePauseResume}
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#C7CDD6] bg-white px-3.5 text-[13px] font-medium text-[#14171C] hover:bg-[#F5F6F7] cursor-pointer"
            >
              {status === 'recording' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              <span>{status === 'recording' ? 'Pause' : 'Resume'}</span>
            </button>
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#14171C] px-4 text-[13px] font-medium text-white hover:bg-[#272D36] cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Stop</span>
            </button>
          </>
        )}

        {status === 'ready' && (
          <>
            <button
              type="button"
              onClick={handleQueue}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-[#C73A12] px-4 text-[13px] font-medium text-white whitespace-nowrap hover:bg-[#A82F0D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
            >
              <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
              <span>Convert Recording to {formatLabel}</span>
            </button>
            <button
              type="button"
              onClick={handleDiscard}
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#C7CDD6] bg-white px-3.5 text-[13px] font-medium text-[#4B5563] hover:bg-[#FEECEC] hover:text-[#B42318] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Discard</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

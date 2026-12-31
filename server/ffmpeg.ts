import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const SYSTEM_FFMPEG_CANDIDATES = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'];
const SYSTEM_FFPROBE_CANDIDATES = ['/usr/bin/ffprobe', '/usr/local/bin/ffprobe', '/opt/homebrew/bin/ffprobe'];

function ensureExecutable(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    try {
      fs.accessSync(filePath, fs.constants.X_OK);
      return true;
    } catch {
      // Best-effort restore execute permission if package extraction stripped it
      fs.chmodSync(filePath, 0o755);
      fs.accessSync(filePath, fs.constants.X_OK);
      return true;
    }
  } catch {
    return false;
  }
}

function loadBundledFfmpegPath(): string | null {
  try {
    const mod = require('ffmpeg-static') as string | { default?: string } | null;
    if (typeof mod === 'string') return mod;
    if (mod && typeof mod.default === 'string') return mod.default;
    return null;
  } catch {
    return null;
  }
}

function loadBundledFfprobePath(): string | null {
  try {
    const mod = require('ffprobe-static') as { path?: string; default?: { path?: string } } | null;
    if (mod && typeof mod.path === 'string') return mod.path;
    if (mod?.default && typeof mod.default.path === 'string') return mod.default.path;
    return null;
  } catch {
    return null;
  }
}

let cachedFfmpegPath: string | null = null;
let cachedFfprobePath: string | null = null;

/**
 * Resolve an executable ffmpeg binary path across local dev and minimal Cloud Run containers.
 * Prefers explicit env var, then bundled static binary, then standard system paths, then PATH.
 */
export function resolveFfmpegBinary(): string {
  if (cachedFfmpegPath && ensureExecutable(cachedFfmpegPath)) {
    return cachedFfmpegPath;
  }

  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath && ensureExecutable(envPath)) {
    cachedFfmpegPath = envPath;
    return envPath;
  }

  const bundled = loadBundledFfmpegPath();
  if (bundled && ensureExecutable(bundled)) {
    cachedFfmpegPath = bundled;
    return bundled;
  }

  for (const candidate of SYSTEM_FFMPEG_CANDIDATES) {
    if (ensureExecutable(candidate)) {
      cachedFfmpegPath = candidate;
      return candidate;
    }
  }

  return 'ffmpeg';
}

/**
 * Resolve an executable ffprobe binary path across local dev and minimal Cloud Run containers.
 * Prefers explicit env var, then bundled static binary, then standard system paths, then PATH.
 */
export function resolveFfprobeBinary(): string {
  if (cachedFfprobePath && ensureExecutable(cachedFfprobePath)) {
    return cachedFfprobePath;
  }

  const envPath = process.env.FFPROBE_PATH?.trim();
  if (envPath && ensureExecutable(envPath)) {
    cachedFfprobePath = envPath;
    return envPath;
  }

  const bundled = loadBundledFfprobePath();
  if (bundled && ensureExecutable(bundled)) {
    cachedFfprobePath = bundled;
    return bundled;
  }

  for (const candidate of SYSTEM_FFPROBE_CANDIDATES) {
    if (ensureExecutable(candidate)) {
      cachedFfprobePath = candidate;
      return candidate;
    }
  }

  return 'ffprobe';
}

export function formatSpawnBinaryError(err: unknown, binaryName: 'ffmpeg' | 'ffprobe'): string {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOENT') {
    return `The audio engine (${binaryName}) could not be found on the server. Please redeploy or try again in a moment.`;
  }
  return err instanceof Error ? err.message : `Failed to run ${binaryName}.`;
}

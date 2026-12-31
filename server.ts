import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  AUDIO_FORMATS,
  SAMPLE_CLIPS,
  isValidFormatId,
  type AudioFormatId,
} from './src/shared/formats.ts';
import {
  MAX_MEDIA_BYTES,
  cancelAndRemoveJob,
  createTempUploadPath,
  ensureSampleAudioFile,
  getJobFileInfo,
  getJobSnapshot,
  inspectRemoteUrl,
  probeRemoteUrl,
  startSampleConversionJob,
  startUploadedFileConversionJob,
  startUrlConversionJob,
  subscribeToJob,
  type ConvertRequestOptions,
} from './server/media.ts';
import { UrlValidationError, validateRemoteMediaUrl } from './server/security.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const isProd = process.env.NODE_ENV === 'production';

function handleApiError(res: Response, err: unknown) {
  if (err instanceof UrlValidationError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(500).json({ error: message });
}

function sendAudioStream(req: Request, res: Response, filePath: string, mimeType: string, filename?: string, asAttachment = false) {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Audio file is no longer available on the server. Convert it again to download.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const total = stat.size;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Cache-Control', 'no-store');

  if (filename) {
    const disposition = asAttachment ? 'attachment' : 'inline';
    const safeAscii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader && !asAttachment) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.setHeader('Content-Length', String(total));
  fs.createReadStream(filePath).pipe(res);
}

function parseOptionsPayload(body: Record<string, unknown> | undefined): Partial<ConvertRequestOptions> {
  if (!body || typeof body !== 'object') return {};
  const format: AudioFormatId | undefined = isValidFormatId(body.format) ? body.format : undefined;
  return {
    format,
    qualityId: typeof body.qualityId === 'string' ? body.qualityId : undefined,
    sampleRate: typeof body.sampleRate === 'number' ? body.sampleRate : null,
    channels: body.channels === 1 || body.channels === 2 ? body.channels : null,
    normalize: Boolean(body.normalize),
    trimStart: typeof body.trimStart === 'string' ? body.trimStart : '',
    trimEnd: typeof body.trimEnd === 'string' ? body.trimEnd : '',
    title: typeof body.title === 'string' ? body.title : '',
    artist: typeof body.artist === 'string' ? body.artist : '',
    album: typeof body.album === 'string' ? body.album : '',
  };
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Health & catalog
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, formats: AUDIO_FORMATS.length });
  });

  app.get('/api/formats', (_req, res) => {
    res.json({ formats: AUDIO_FORMATS });
  });

  app.get('/api/samples', (_req, res) => {
    res.json({
      samples: SAMPLE_CLIPS.map((clip) => ({
        ...clip,
        audioUrl: `/api/samples/${encodeURIComponent(clip.id)}/audio`,
      })),
    });
  });

  app.get('/api/samples/:id/audio', async (req, res) => {
    try {
      const samplePath = await ensureSampleAudioFile(req.params.id);
      sendAudioStream(req, res, samplePath, 'audio/wav', `${req.params.id}.wav`, false);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // JSON parser for metadata / URL conversion routes (keep body limit tight)
  const jsonParser = express.json({ limit: '64kb' });

  app.post('/api/inspect', jsonParser, async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      const result = await inspectRemoteUrl(url);
      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/probe', jsonParser, async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      const meta = await probeRemoteUrl(url);
      res.json(meta);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/convert/url', jsonParser, async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      // Fast synchronous syntax check (DNS + redirects happen cleanly inside the streaming job too,
      // and we validate DNS up front so invalid/private links reject immediately with HTTP 400/422)
      await validateRemoteMediaUrl(url);
      const options = parseOptionsPayload(req.body?.options);
      const snapshot = startUrlConversionJob(url, options);
      res.status(202).json(snapshot);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/convert/sample', jsonParser, (req, res) => {
    try {
      const sampleId = typeof req.body?.sampleId === 'string' ? req.body.sampleId : '';
      const options = parseOptionsPayload(req.body?.options);
      const snapshot = startSampleConversionJob(sampleId, options);
      res.status(202).json(snapshot);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Raw binary streaming upload route for local files (no multipart memory overhead)
  app.post('/api/convert/upload', (req, res) => {
    const rawNameHeader = req.headers['x-file-name'];
    const rawOptsHeader = req.headers['x-conversion-options'];
    const decodedName = typeof rawNameHeader === 'string' ? safeDecode(rawNameHeader) : 'uploaded-audio';
    let parsedOpts: Partial<ConvertRequestOptions> = {};
    if (typeof rawOptsHeader === 'string') {
      try {
        parsedOpts = parseOptionsPayload(JSON.parse(safeDecode(rawOptsHeader)));
      } catch {
        res.status(400).json({ error: 'Invalid conversion options payload.' });
        return;
      }
    }

    const declaredLength = req.headers['content-length']
      ? Number.parseInt(req.headers['content-length'], 10)
      : null;
    if (declaredLength && declaredLength > MAX_MEDIA_BYTES) {
      res.status(413).json({ error: `File exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.` });
      return;
    }

    const tempPath = createTempUploadPath();
    const writeStream = fs.createWriteStream(tempPath);
    let received = 0;
    let aborted = false;

    const failUpload = (status: number, message: string) => {
      if (aborted) return;
      aborted = true;
      writeStream.destroy();
      fs.rm(tempPath, { force: true }, () => {});
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      received += chunk.length;
      if (received > MAX_MEDIA_BYTES) {
        failUpload(413, `File exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`);
        req.destroy();
      }
    });

    req.on('error', () => failUpload(400, 'Upload interrupted before finishing.'));
    writeStream.on('error', () => failUpload(500, 'Could not write uploaded file to temporary storage.'));

    req.pipe(writeStream);
    writeStream.on('finish', () => {
      if (aborted) return;
      if (received === 0) {
        failUpload(400, 'Uploaded file is empty.');
        return;
      }
      try {
        const rawSourceKind = req.headers['x-source-kind'];
        const sourceKind: 'file' | 'recording' = rawSourceKind === 'recording' ? 'recording' : 'file';
        const snapshot = startUploadedFileConversionJob(tempPath, decodedName, parsedOpts, sourceKind);
        res.status(202).json(snapshot);
      } catch (err) {
        fs.rm(tempPath, { force: true }, () => {});
        handleApiError(res, err);
      }
    });
  });

  app.get('/api/jobs/:id', (req, res) => {
    const snap = getJobSnapshot(req.params.id);
    if (!snap) {
      res.status(404).json({ error: 'Conversion job not found or expired.' });
      return;
    }
    res.json(snap);
  });

  // Server-Sent Events stream for smooth real-time progress bars
  app.get('/api/jobs/:id/events', (req, res) => {
    const snap = getJobSnapshot(req.params.id);
    if (!snap) {
      res.status(404).json({ error: 'Conversion job not found or expired.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    const send = (payload: unknown) => {
      if (closed) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const unsubscribe = subscribeToJob(req.params.id, (next) => {
      send(next);
      if (next.phase === 'done' || next.phase === 'error' || next.phase === 'cancelled') {
        closed = true;
        unsubscribe?.();
        res.end();
      }
    });

    req.on('close', () => {
      closed = true;
      unsubscribe?.();
    });
  });

  app.get('/api/jobs/:id/stream', (req, res) => {
    const info = getJobFileInfo(req.params.id);
    if (!info) {
      res.status(404).json({ error: 'Converted file is no longer available. Please convert again.' });
      return;
    }
    sendAudioStream(req, res, info.path, info.mimeType, info.filename, false);
  });

  app.get('/api/jobs/:id/download', (req, res) => {
    const info = getJobFileInfo(req.params.id);
    if (!info) {
      res.status(404).json({ error: 'Converted file is no longer available. Please convert again.' });
      return;
    }
    sendAudioStream(req, res, info.path, info.mimeType, info.filename, true);
  });

  app.delete('/api/jobs/:id', (req, res) => {
    const removed = cancelAndRemoveJob(req.params.id);
    res.json({ ok: removed });
  });

  // Unknown API route returns JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return app;
}

function safeDecode(input: string): string {
  try {
    return decodeURIComponent(input);
  } catch {
    return input;
  }
}

createApp()
  .then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Sounddrop server listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start Sounddrop server:', err);
    process.exit(1);
  });

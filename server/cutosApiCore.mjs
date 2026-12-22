import express from 'express';
import ffmpegPath from 'ffmpeg-static';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCutOSAgentTurn, streamCutOSAgentTurn } from './agent/kodeRuntime.mjs';
import { createAgentRouter } from './agent/router.mjs';
import { createJianyingRouter } from './jianyingApiCore.mjs';

function startJsonLineStream(res) {
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
}

function writeJsonLine(res, payload) {
  res.write(`${JSON.stringify(payload)}\n`);
}

function getRequestOrigin(req) {
  const protocol = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim() || 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  return host ? `${protocol}://${host}` : '';
}

function absolutizeModelConfig(req, payload = {}) {
  const apiBase = String(payload?.modelConfig?.apiBase || '').trim();
  if (!apiBase || /^https?:\/\//i.test(apiBase)) {
    return payload;
  }

  const origin = getRequestOrigin(req);
  if (!origin) {
    return payload;
  }

  const normalizedPath = apiBase.startsWith('/') ? apiBase : `/${apiBase}`;
  return {
    ...payload,
    modelConfig: {
      ...payload.modelConfig,
      apiBase: `${origin}${normalizedPath}`,
    },
  };
}

async function parseStreamedText(response) {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Unable to read streamed response body');
  }

  const decoder = new TextDecoder();
  let text = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    const lines = chunk.split('\n').filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]');
    for (const line of lines) {
      try {
        const json = JSON.parse(line.slice(6));
        const content = json.choices?.[0]?.delta?.content;
        if (typeof content === 'string') {
          text += content;
        }
      } catch {
        // ignore malformed delta chunks
      }
    }
  }

  return text.trim();
}

function inferExtensionFromMimeType(contentType = '') {
  const normalized = String(contentType).toLowerCase();
  if (normalized.includes('quicktime')) return 'mov';
  if (normalized.includes('webm')) return 'webm';
  if (normalized.includes('wav')) return 'wav';
  if (normalized.includes('mpeg') || normalized.includes('mp3')) return 'mp3';
  if (normalized.includes('ogg')) return 'ogg';
  if (normalized.includes('aac')) return 'aac';
  if (normalized.includes('m4a') || normalized.includes('mp4') || normalized.includes('audio/mp4')) return 'mp4';
  return '';
}

function inferExtensionFromUrl(url = '') {
  const normalized = String(url).split('?')[0].toLowerCase();
  if (normalized.endsWith('.mov')) return 'mov';
  if (normalized.endsWith('.webm')) return 'webm';
  if (normalized.endsWith('.wav')) return 'wav';
  if (normalized.endsWith('.mp3')) return 'mp3';
  if (normalized.endsWith('.ogg') || normalized.endsWith('.ogv')) return 'ogg';
  if (normalized.endsWith('.aac')) return 'aac';
  if (normalized.endsWith('.m4a') || normalized.endsWith('.mp4')) return 'mp4';
  return '';
}

function decodeDataUrl(dataUrl) {
  const match = String(dataUrl).match(/^data:([^;,]+)?(?:;charset=[^;,]+)?(?:;base64)?,([\s\S]+)$/i);
  if (!match) {
    throw new Error('Invalid data URL payload');
  }

  const contentType = match[1] || 'application/octet-stream';
  const payload = match[2] || '';
  return {
    buffer: Buffer.from(payload, 'base64'),
    contentType,
    extension: inferExtensionFromMimeType(contentType) || 'bin',
  };
}

async function loadSourceMedia(payload) {
  const sourceDataUrl = typeof payload?.sourceDataUrl === 'string' ? payload.sourceDataUrl.trim() : '';
  if (sourceDataUrl) {
    return decodeDataUrl(sourceDataUrl);
  }

  const sourceUrl = typeof payload?.sourceUrl === 'string' ? payload.sourceUrl.trim() : '';
  if (!sourceUrl) {
    throw new Error('Missing sourceUrl or sourceDataUrl');
  }

  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`Unable to fetch source media: HTTP ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    buffer,
    contentType,
    extension: inferExtensionFromMimeType(contentType) || inferExtensionFromUrl(sourceUrl) || 'mp4',
  };
}

function buildAudioDataUrl(buffer, contentType = 'audio/wav') {
  return `data:${contentType};base64,${buffer.toString('base64')}`;
}

async function runFfmpegTransform({ inputBuffer, inputExtension, outputExtension, buildArgs }) {
  const ffmpegExecutable = process.env.FFMPEG_PATH || ffmpegPath;
  if (!ffmpegExecutable) {
    throw new Error('FFmpeg is unavailable on the server.');
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cutos-audio-'));
  const inputPath = path.join(tempDir, `input.${inputExtension || 'mp4'}`);
  const outputPath = path.join(tempDir, `output.${outputExtension}`);

  try {
    await fs.writeFile(inputPath, inputBuffer);

    const args = buildArgs({ inputPath, outputPath });
    const stderrChunks = [];

    await new Promise((resolve, reject) => {
      const child = spawn(ffmpegExecutable, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });

      child.stderr.on('data', (chunk) => {
        stderrChunks.push(Buffer.from(chunk));
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve();
          return;
        }

        const stderrText = Buffer.concat(stderrChunks).toString('utf8').trim();
        reject(new Error(stderrText || `FFmpeg exited with code ${code}`));
      });
    });

    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function extractTranscriptionAudioDataUrl(payload) {
  const source = await loadSourceMedia(payload);
  const audioBuffer = await runFfmpegTransform({
    inputBuffer: source.buffer,
    inputExtension: source.extension,
    outputExtension: 'wav',
    buildArgs: ({ inputPath, outputPath }) => [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      outputPath,
    ],
  });

  return buildAudioDataUrl(audioBuffer, 'audio/wav');
}

async function requestDashScopeTranscription({ audioDataUrl, apiKey, targetLang = 'zh' }) {
  if (!audioDataUrl || !apiKey) {
    throw new Error('Missing audioDataUrl or apiKey');
  }

  const formatMatch = String(audioDataUrl).match(/^data:audio\/([\w.+-]+);base64,/i);
  const format = formatMatch ? formatMatch[1] : 'wav';

  const response = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'qwen3-livetranslate-flash',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              input_audio: {
                data: audioDataUrl,
                format,
              },
            },
          ],
        },
      ],
      modalities: ['text'],
      stream: true,
      stream_options: { include_usage: true },
      translation_options: {
        target_lang: targetLang,
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText?.slice(0, 500) || `HTTP ${response.status}`);
  }

  return parseStreamedText(response);
}

async function handleAgent(req, res) {
  const normalizedBody = absolutizeModelConfig(req, req.body || {});
  const { input, timelineState, modelConfig, agentId } = normalizedBody;

  if (!input || !String(input).trim()) {
    res.status(400).json({ error: 'Missing input' });
    return;
  }

  if (!modelConfig?.apiKey || !modelConfig?.model) {
    res.status(400).json({ error: 'Missing modelConfig.apiKey or modelConfig.model' });
    return;
  }

  const result = await runCutOSAgentTurn({
    agentId: String(agentId || 'cutos-default'),
    input: String(input),
    timelineState,
    modelConfig,
  });

  res.json(result);
}

async function handleAgentStream(req, res) {
  const normalizedBody = absolutizeModelConfig(req, req.body || {});
  const { input, timelineState, modelConfig, agentId } = normalizedBody;

  if (!input || !String(input).trim()) {
    res.status(400).json({ error: 'Missing input' });
    return;
  }

  if (!modelConfig?.apiKey || !modelConfig?.model) {
    res.status(400).json({ error: 'Missing modelConfig.apiKey or modelConfig.model' });
    return;
  }

  startJsonLineStream(res);
  const result = await streamCutOSAgentTurn({
    agentId: String(agentId || 'cutos-default'),
    input: String(input),
    timelineState,
    modelConfig,
    onTextDelta: ({ delta, text }) => {
      writeJsonLine(res, { type: 'text-delta', delta, text });
    },
    onEvent: (event) => {
      writeJsonLine(res, { type: 'event', event });
    },
  });

  writeJsonLine(res, { type: 'result', result });
}

async function handleTranscribe(req, res) {
  const { audioDataUrl, apiKey, targetLang = 'zh' } = req.body || {};

  if (!audioDataUrl || !apiKey) {
    res.status(400).json({ error: 'Missing audioDataUrl or apiKey' });
    return;
  }

  const text = await requestDashScopeTranscription({ audioDataUrl, apiKey, targetLang });
  res.json({ text });
}

async function handleCaptions(req, res) {
  const { mediaId, storageUrl, apiKey, language } = req.body || {};

  if (!mediaId || !storageUrl) {
    res.status(400).json({ error: 'Missing mediaId or storageUrl' });
    return;
  }

  const key = apiKey || process.env.DASHSCOPE_API_KEY;
  if (!key) {
    res.status(400).json({ error: 'Missing apiKey or DASHSCOPE_API_KEY' });
    return;
  }

  const mediaResponse = await fetch(storageUrl);
  if (!mediaResponse.ok) {
    res.status(400).json({ error: 'Unable to fetch media file' });
    return;
  }

  const blob = await mediaResponse.blob();
  const buffer = Buffer.from(await blob.arrayBuffer());
  const base64 = buffer.toString('base64');
  const contentType = mediaResponse.headers.get('content-type') || '';
  const format = contentType.includes('webm') ? 'webm' : contentType.includes('mp3') ? 'mp3' : 'mp4';

  const response = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: 'qwen3-livetranslate-flash',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              input_audio: {
                data: `data:audio/${format};base64,${base64}`,
                format,
              },
            },
          ],
        },
      ],
      modalities: ['text'],
      stream: false,
      translation_options: {
        target_lang: language || 'zh',
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    res.status(response.status).json({ error: errorText?.slice(0, 500) || 'Caption generation failed' });
    return;
  }

  const data = await response.json();
  const fullText = data.choices?.[0]?.message?.content?.trim() || '';
  const duration = 0;
  const captions = fullText ? [{ word: fullText, start: 0, end: duration || 10 }] : [];

  res.json({
    mediaId,
    captions,
    fullText,
    duration,
    language: language || 'zh',
  });
}

async function handleDub(req, res) {
  const { sourceUrl, sourceDataUrl, apiKey, targetLanguage = 'zh' } = req.body || {};

  if (!sourceUrl && !sourceDataUrl) {
    res.status(400).json({ error: 'Missing sourceUrl or sourceDataUrl' });
    return;
  }

  const key = apiKey || process.env.DASHSCOPE_API_KEY;
  if (!key) {
    res.status(400).json({ error: 'Missing apiKey or DASHSCOPE_API_KEY' });
    return;
  }

  const audioDataUrl = await extractTranscriptionAudioDataUrl({ sourceUrl, sourceDataUrl });
  const text = await requestDashScopeTranscription({
    audioDataUrl,
    apiKey: key,
    targetLang: targetLanguage || 'zh',
  });

  if (!String(text || '').trim()) {
    res.status(422).json({ error: 'No spoken content detected for dubbing' });
    return;
  }

  res.json({
    text: String(text).trim(),
    targetLanguage: targetLanguage || 'zh',
  });
}

async function handleIsolateVoice(req, res) {
  const { sourceUrl, sourceDataUrl } = req.body || {};

  if (!sourceUrl && !sourceDataUrl) {
    res.status(400).json({ error: 'Missing sourceUrl or sourceDataUrl' });
    return;
  }

  const source = await loadSourceMedia({ sourceUrl, sourceDataUrl });
  const isolatedBuffer = await runFfmpegTransform({
    inputBuffer: source.buffer,
    inputExtension: source.extension,
    outputExtension: 'wav',
    buildArgs: ({ inputPath, outputPath }) => [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-af',
      'highpass=f=120,lowpass=f=8000,afftdn=nf=-25,volume=1.8',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      outputPath,
    ],
  });

  res.json({
    audioDataUrl: buildAudioDataUrl(isolatedBuffer, 'audio/wav'),
  });
}

function normalizeUploadExtension(contentType = '') {
  const normalized = String(contentType).toLowerCase();
  if (normalized.includes('mp4')) return 'mp4';
  if (normalized.includes('ogg')) return 'ogv';
  return 'webm';
}

async function transcodeBufferToMp4(inputBuffer, inputExtension) {
  return runFfmpegTransform({
    inputBuffer,
    inputExtension,
    outputExtension: 'mp4',
    buildArgs: ({ inputPath, outputPath }) => [
      '-y',
      '-i',
      inputPath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      outputPath,
    ],
  });
}

async function handleExportMp4(req, res) {
  const inputBuffer = Buffer.isBuffer(req.body)
    ? req.body
    : req.body
      ? Buffer.from(req.body)
      : null;

  if (!inputBuffer || inputBuffer.length === 0) {
    res.status(400).json({ error: 'Missing export payload' });
    return;
  }

  const inputExtension = normalizeUploadExtension(req.headers['content-type']);
  const outputBuffer = await transcodeBufferToMp4(inputBuffer, inputExtension);
  const requestId = randomUUID();

  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Content-Length', String(outputBuffer.length));
  res.setHeader('Content-Disposition', `inline; filename="cutos-export-${requestId}.mp4"`);
  res.status(200).send(outputBuffer);
}

async function handleViduProxy(req, res) {
  const method = String(req.body?.method || 'GET').trim().toUpperCase();
  const upstreamPath = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
  const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  const payload = req.body?.body;

  if (!apiKey) {
    res.status(400).json({ error: 'Missing apiKey' });
    return;
  }

  if (!upstreamPath || !upstreamPath.startsWith('/ent/v2/')) {
    res.status(400).json({ error: 'Invalid Vidu path' });
    return;
  }

  if (!['GET', 'POST'].includes(method)) {
    res.status(400).json({ error: 'Unsupported method' });
    return;
  }

  const upstreamResponse = await fetch(`https://api.vidu.cn${upstreamPath}`, {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: `Token ${apiKey}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    body: method === 'POST' ? JSON.stringify(payload || {}) : undefined,
  });

  const contentType = upstreamResponse.headers.get('content-type') || 'application/json; charset=utf-8';
  const responseText = await upstreamResponse.text();

  res.status(upstreamResponse.status);
  res.setHeader('Content-Type', contentType);
  res.send(responseText);
}

export function createCutOSRouter() {
  const router = express.Router();
  router.use(express.json({ limit: '100mb' }));

  router.post('/agent', async (req, res) => {
    try {
      await handleAgent(req, res);
    } catch (error) {
      console.error('[CutOS Agent] Error:', error);
      res.status(500).json({ error: error?.message || 'Agent request failed' });
    }
  });

  router.post('/agent/stream', async (req, res) => {
    try {
      await handleAgentStream(req, res);
    } catch (error) {
      console.error('[CutOS Agent Stream] Error:', error);
      if (res.headersSent) {
        writeJsonLine(res, {
          type: 'error',
          error: error?.message || 'Agent stream failed',
        });
      } else {
        res.status(500).json({ error: error?.message || 'Agent stream failed' });
        return;
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  router.post('/transcribe', async (req, res) => {
    try {
      await handleTranscribe(req, res);
    } catch (error) {
      console.error('[CutOS Transcribe] Error:', error);
      res.status(500).json({ error: error?.message || 'Transcription failed' });
    }
  });

  router.post('/captions', async (req, res) => {
    try {
      await handleCaptions(req, res);
    } catch (error) {
      console.error('[CutOS Captions] Error:', error);
      res.status(500).json({ error: error?.message || 'Caption generation failed' });
    }
  });

  router.post('/dub', async (req, res) => {
    try {
      await handleDub(req, res);
    } catch (error) {
      console.error('[CutOS Dub] Error:', error);
      res.status(500).json({ error: error?.message || 'Dub generation failed' });
    }
  });

  router.post('/isolate-voice', async (req, res) => {
    try {
      await handleIsolateVoice(req, res);
    } catch (error) {
      console.error('[CutOS Isolate Voice] Error:', error);
      res.status(500).json({ error: error?.message || 'Voice isolation failed' });
    }
  });

  router.post('/vidu', async (req, res) => {
    try {
      await handleViduProxy(req, res);
    } catch (error) {
      console.error('[CutOS Vidu Proxy] Error:', error);
      res.status(500).json({ error: error?.message || 'Vidu proxy failed' });
    }
  });

  router.post(
    '/export/mp4',
    express.raw({ limit: '500mb', type: () => true }),
    async (req, res) => {
      try {
        await handleExportMp4(req, res);
      } catch (error) {
        console.error('[CutOS Export MP4] Error:', error);
        res.status(500).json({ error: error?.message || 'MP4 export failed' });
      }
    }
  );

  return router;
}

export function createCutOSApp() {
  const app = express();
  app.use('/api/cutos', createCutOSRouter());
  app.use('/api/jianying', createJianyingRouter());
  app.use('/api/agent', createAgentRouter());
  return app;
}

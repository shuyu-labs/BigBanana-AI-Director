import express from 'express';
import {
  getKodeSessionStats,
  resetKodeSessions,
  runDramaAgentTurn,
  streamDramaAgentTurn,
} from './kodeRuntime.mjs';

const startJsonLineStream = (res) => {
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
};

const writeJsonLine = (res, payload) => {
  res.write(`${JSON.stringify(payload)}\n`);
};

const getRequestOrigin = (req) => {
  const protocol = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim() || 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  return host ? `${protocol}://${host}` : '';
};

const absolutizeModelConfig = (req, payload = {}) => {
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
};

export function createAgentRouter() {
  const router = express.Router();
  router.use(express.json({ limit: '100mb' }));

  router.post('/drama', async (req, res) => {
    try {
      const result = await runDramaAgentTurn(absolutizeModelConfig(req, req.body || {}));
      res.json(result);
    } catch (error) {
      console.error('[Drama Agent] Error:', error);
      res.status(500).json({ error: error?.message || 'Drama agent request failed' });
    }
  });

  router.post('/drama/stream', async (req, res) => {
    const controller = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      startJsonLineStream(res);
      const normalizedBody = absolutizeModelConfig(req, req.body || {});
      const result = await streamDramaAgentTurn({
        ...normalizedBody,
        signal: controller.signal,
        onTextDelta: ({ delta, text }) => {
          writeJsonLine(res, { type: 'text-delta', delta, text });
        },
        onEvent: (event) => {
          writeJsonLine(res, { type: 'event', event });
        },
      });
      writeJsonLine(res, { type: 'result', result });
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('[Drama Agent Stream] Error:', error);
      if (res.headersSent) {
        writeJsonLine(res, {
          type: 'error',
          error: error?.message || 'Drama agent stream failed',
        });
      } else {
        res.status(500).json({ error: error?.message || 'Drama agent stream failed' });
        return;
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  router.get('/sessions', async (req, res) => {
    try {
      const prefix =
        typeof req.query?.prefix === 'string' && req.query.prefix.trim()
          ? req.query.prefix.trim()
          : undefined;
      const result = await getKodeSessionStats({ prefix });
      res.json(result);
    } catch (error) {
      console.error('[KODE Sessions] Stats error:', error);
      res.status(500).json({ error: error?.message || 'Failed to load KODE session stats' });
    }
  });

  router.post('/sessions/reset', async (req, res) => {
    try {
      const payload = req.body || {};
      const agentId =
        typeof payload.agentId === 'string' && payload.agentId.trim()
          ? payload.agentId.trim()
          : undefined;
      const prefix =
        typeof payload.prefix === 'string' && payload.prefix.trim()
          ? payload.prefix.trim()
          : undefined;
      const resetAll = payload.resetAll === true;

      if (!agentId && !prefix && !resetAll) {
        res.status(400).json({ error: 'Missing reset target' });
        return;
      }

      const result = await resetKodeSessions({ agentId, prefix, resetAll });
      res.json(result);
    } catch (error) {
      console.error('[KODE Sessions] Reset error:', error);
      res.status(500).json({ error: error?.message || 'Failed to reset KODE sessions' });
    }
  });

  return router;
}

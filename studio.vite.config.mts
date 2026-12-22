import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import JavaScriptObfuscator from 'javascript-obfuscator';
import { createNewApiProxyHandler } from './server/newApiProxyCore.mjs';
import { createCutOSRouter } from './server/cutosApiCore.mjs';
import { createJianyingRouter } from './server/jianyingApiCore.mjs';
import { createAgentRouter } from './server/agent/router.mjs';

const workspaceRoot = fileURLToPath(new URL('.', import.meta.url));

const FRONTEND_OBFUSCATION_OPTIONS = {
  compact: true,
  // Flattening turns short-circuited expressions into eager function arguments.
  // In production this evaluated draft.text even when there was no recovery draft.
  controlFlowFlattening: false,
  identifierNamesGenerator: 'hexadecimal' as const,
  renameGlobals: false,
  sourceMap: false,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayEncoding: ['base64'] as ('base64')[],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.75,
  target: 'browser' as const,
};

const createProductionObfuscationPlugin = (): Plugin => ({
  name: 'production-code-obfuscation',
  apply: 'build',
  enforce: 'post',
  generateBundle: {
    // Vite must resolve dynamic imports and their CSS before string obfuscation.
    order: 'post',
    handler(_, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        output.code = JavaScriptObfuscator.obfuscate(
          output.code,
          FRONTEND_OBFUSCATION_OPTIONS
        ).getObfuscatedCode();
        output.map = null;
      }
    },
  },
});

const createDevMediaProxyPlugin = (): Plugin => ({
  name: 'dev-media-proxy',
  configureServer(server) {
    const handler = async (req: any, res: any) => {
      try {
        const requestUrl = new URL(req.url || '', 'http://localhost');
        const target = requestUrl.searchParams.get('url');

        if (!target) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Missing url query parameter.' }));
          return;
        }

        let targetUrl: URL;
        try {
          targetUrl = new URL(target);
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Invalid url value.' }));
          return;
        }

        if (!['http:', 'https:'].includes(targetUrl.protocol)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Only http/https URLs are allowed.' }));
          return;
        }

        const upstream = await fetch(targetUrl.toString(), {
          method: 'GET',
          headers: req.headers.range ? { range: String(req.headers.range) } : undefined,
          redirect: 'follow',
        });

        res.statusCode = upstream.status;
        const passthroughHeaders = [
          'content-type',
          'content-length',
          'content-range',
          'accept-ranges',
          'cache-control',
          'etag',
          'last-modified',
          'expires',
        ];

        passthroughHeaders.forEach((key) => {
          const value = upstream.headers.get(key);
          if (value) {
            res.setHeader(key, value);
          }
        });

        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.end(buffer);
      } catch (error: any) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: 'Media proxy failed.',
            detail: error?.message || String(error),
          })
        );
      }
    };

    server.middlewares.use('/api/media-proxy', handler);
  },
});

const createDevNewApiProxyPlugin = (defaultGatewayEndpoint?: string): Plugin => ({
  name: 'dev-new-api-proxy',
  configureServer(server) {
    const handler = createNewApiProxyHandler({ defaultGatewayEndpoint });
    server.middlewares.use(handler as any);
  },
});

// Vite dev middlewares expose raw Node req/res, so Express routers need an app
// wrapper to attach helpers like res.status() and res.json().
const createDevExpressApiPlugin = (
  name: string,
  mountPath: string,
  createRouter: () => any,
): Plugin => ({
  name,
  configureServer(server) {
    const app = express();
    app.use(mountPath, createRouter());
    server.middlewares.use(app as any);
  },
});

const createDevCutOSApiPlugin = (): Plugin =>
  createDevExpressApiPlugin('dev-cutos-api', '/api/cutos', createCutOSRouter);

const createDevJianyingApiPlugin = (): Plugin =>
  createDevExpressApiPlugin('dev-jianying-api', '/api/jianying', createJianyingRouter);

const createDevAgentApiPlugin = (): Plugin =>
  createDevExpressApiPlugin('dev-agent-api', '/api/agent', createAgentRouter);

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [
        react(),
        createDevMediaProxyPlugin(),
        createDevNewApiProxyPlugin(env.VITE_NEW_API_ENDPOINT),
        createDevCutOSApiPlugin(),
        createDevJianyingApiPlugin(),
        createDevAgentApiPlugin(),
        createProductionObfuscationPlugin(),
      ],
      define: {
        'process.env.API_KEY': JSON.stringify(env.ANTSK_API_KEY),
        'process.env.ANTSK_API_KEY': JSON.stringify(env.ANTSK_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(workspaceRoot),
        }
      },
      build: {
        chunkSizeWarningLimit: 1024,
        sourcemap: false,
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (id.includes('node_modules/lucide-react')) return 'icons';
              if (id.includes('node_modules/jszip')) return 'zip';
              if (id.includes('node_modules/framer-motion') || id.includes('node_modules/motion')) return 'motion';
              // Keep React and the editor UI in Rollup's default graph.
              // Splitting them aggressively caused a production-only chunk cycle
              // where the React chunk imported the editor chunk back.
            },
          },
        },
      }
    };
});

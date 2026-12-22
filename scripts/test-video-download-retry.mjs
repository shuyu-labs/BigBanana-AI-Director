import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'bigbanana-video-download-test-'));
const outputFile = path.join(temporaryDirectory, 'videoDownloadService.mjs');
const storageOutputFile = path.join(temporaryDirectory, 'videoStorageService.mjs');
const openAiOutputFile = path.join(temporaryDirectory, 'openaiAsyncBase.mjs');
const adapterOutputFile = path.join(temporaryDirectory, 'videoAdapter.mjs');

const videoResponse = (body = 'video-bytes', status = 200) =>
  new Response(body, {
    status,
    headers: { 'content-type': 'video/mp4' },
  });

const noWait = async () => undefined;

try {
  await build({
    entryPoints: [path.resolve('services/videoDownloadService.ts')],
    outfile: outputFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
  });

  const {
    VideoDownloadError,
    downloadVideoBlobWithRetry,
  } = await import(`${pathToFileURL(outputFile).href}?test=${Date.now()}`);

  let immediateAttempts = 0;
  const immediateBlob = await downloadVideoBlobWithRetry(
    'https://example.com/immediate.mp4',
    async () => {
      immediateAttempts += 1;
      return videoResponse();
    },
    { wait: noWait },
  );
  assert.equal(await immediateBlob.text(), 'video-bytes');
  assert.equal(immediateAttempts, 1);

  let recoveredAttempts = 0;
  const recoveredBlob = await downloadVideoBlobWithRetry(
    'https://example.com/recovered.mp4',
    async () => {
      recoveredAttempts += 1;
      if (recoveredAttempts === 1) throw new TypeError('Failed to fetch');
      return videoResponse('recovered-video');
    },
    { wait: noWait },
  );
  assert.equal(await recoveredBlob.text(), 'recovered-video');
  assert.equal(recoveredAttempts, 2);

  let thirdAttemptSuccesses = 0;
  const thirdAttemptBlob = await downloadVideoBlobWithRetry(
    'https://example.com/third-attempt.mp4',
    async () => {
      thirdAttemptSuccesses += 1;
      if (thirdAttemptSuccesses < 3) return videoResponse('upstream unavailable', 503);
      return videoResponse('third-attempt-video');
    },
    { wait: noWait },
  );
  assert.equal(await thirdAttemptBlob.text(), 'third-attempt-video');
  assert.equal(thirdAttemptSuccesses, 3);

  let emptyBodyAttempts = 0;
  const nonEmptyBlob = await downloadVideoBlobWithRetry(
    'https://example.com/empty-then-valid.mp4',
    async () => {
      emptyBodyAttempts += 1;
      return emptyBodyAttempts === 1 ? videoResponse('') : videoResponse('non-empty-video');
    },
    { wait: noWait },
  );
  assert.equal(await nonEmptyBlob.text(), 'non-empty-video');
  assert.equal(emptyBodyAttempts, 2);

  let failedAttempts = 0;
  await assert.rejects(
    () => downloadVideoBlobWithRetry(
      'https://example.com/unavailable.mp4',
      async () => {
        failedAttempts += 1;
        throw new TypeError('Network unavailable');
      },
      { wait: noWait },
    ),
    (error) =>
      error instanceof VideoDownloadError &&
      error.sourceUrl === 'https://example.com/unavailable.mp4' &&
      error.attempts === 3,
  );
  assert.equal(failedAttempts, 3);

  let failedHttpAttempts = 0;
  await assert.rejects(
    () => downloadVideoBlobWithRetry(
      'https://example.com/unavailable-503.mp4',
      async () => {
        failedHttpAttempts += 1;
        return videoResponse('upstream unavailable', 503);
      },
      { wait: noWait },
    ),
    (error) => error instanceof VideoDownloadError && error.attempts === 3,
  );
  assert.equal(failedHttpAttempts, 3);

  let failedBodyReads = 0;
  const bodyReadRecovery = await downloadVideoBlobWithRetry(
    'https://example.com/body-read-recovery.mp4',
    async () => {
      failedBodyReads += 1;
      if (failedBodyReads === 1) {
        return {
          ok: true,
          status: 200,
          blob: async () => { throw new Error('Response body terminated'); },
        };
      }
      return videoResponse('body-read-recovered');
    },
    { wait: noWait },
  );
  assert.equal(await bodyReadRecovery.text(), 'body-read-recovered');
  assert.equal(failedBodyReads, 2);

  await build({
    entryPoints: [path.resolve('services/videoStorageService.ts')],
    outfile: storageOutputFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    define: { 'import.meta.env': '{}' },
  });

  const {
    VideoDownloadError: StorageVideoDownloadError,
    persistGeneratedVideoReference,
    persistVideoReference,
    getVideoDownloadFailureForUrl,
    upsertVideoDownloadFailure,
    removeVideoDownloadFailure,
  } = await import(
    `${pathToFileURL(storageOutputFile).href}?test=${Date.now()}`
  );

  const firstFailedVideoUrl = 'https://example.com/first-failed-video.mp4';
  const secondFailedVideoUrl = 'https://example.com/second-failed-video.mp4';
  const legacyFailure = { url: firstFailedVideoUrl, attempts: 3 };
  const rememberedFailures = upsertVideoDownloadFailure([], legacyFailure);
  assert.deepEqual(
    getVideoDownloadFailureForUrl(rememberedFailures, undefined, firstFailedVideoUrl),
    legacyFailure,
  );
  const failuresAfterSecondVideo = upsertVideoDownloadFailure(
    rememberedFailures,
    { url: secondFailedVideoUrl, attempts: 3 },
  );
  assert.deepEqual(
    getVideoDownloadFailureForUrl(failuresAfterSecondVideo, undefined, firstFailedVideoUrl),
    legacyFailure,
  );
  assert.deepEqual(
    getVideoDownloadFailureForUrl(
      failuresAfterSecondVideo,
      undefined,
      secondFailedVideoUrl,
    ),
    { url: secondFailedVideoUrl, attempts: 3 },
  );
  assert.deepEqual(
    removeVideoDownloadFailure(failuresAfterSecondVideo, firstFailedVideoUrl),
    [{ url: secondFailedVideoUrl, attempts: 3 }],
  );
  assert.deepEqual(
    getVideoDownloadFailureForUrl(
      undefined,
      legacyFailure,
      firstFailedVideoUrl,
    ),
    legacyFailure,
  );
  const protectedContentUrl = 'https://api.example.com/v1/videos/video_failed/content';
  const failedGenerationResult = await persistGeneratedVideoReference(
    async () => { throw new StorageVideoDownloadError(protectedContentUrl, 3, new Error('unavailable')); },
    {},
  );
  assert.deepEqual(failedGenerationResult, {
    videoUrl: protectedContentUrl,
    videoDownloadFailure: { url: protectedContentUrl, attempts: 3 },
  });
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const originalWarn = console.warn;
  let persistenceFetches = 0;
  let persistenceFailure;
  globalThis.fetch = async () => {
    persistenceFetches += 1;
    throw new TypeError('Failed to fetch');
  };
  globalThis.setTimeout = (callback) => {
    queueMicrotask(callback);
    return 0;
  };
  console.warn = () => undefined;
  try {
    const failedUrl = 'https://example.com/persistence-failure.mp4';
    const persisted = await persistVideoReference(failedUrl, {
      downloadWithoutOpfs: true,
      onDownloadFailure: (failure) => {
        persistenceFailure = failure;
      },
    });
    assert.equal(persisted, failedUrl);
    assert.deepEqual(persistenceFailure, { url: failedUrl, attempts: 3 });
    assert.equal(persistenceFetches, 6);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
    console.warn = originalWarn;
  }

  let unsupportedOpfsFetches = 0;
  globalThis.fetch = async () => {
    unsupportedOpfsFetches += 1;
    return videoResponse('should-not-download');
  };
  try {
    const unsupportedOpfsUrl = 'https://example.com/keep-remote-reference.mp4';
    const unchangedReference = await persistVideoReference(unsupportedOpfsUrl);
    assert.equal(unchangedReference, unsupportedOpfsUrl);
    assert.equal(unsupportedOpfsFetches, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }

  const originalNavigator = globalThis.navigator;
  const fakeFiles = new Map();
  const fakeDirectory = {
    async getFileHandle(fileName) {
      return {
        async createWritable() {
          return {
            async write(blob) {
              fakeFiles.set(fileName, blob);
            },
            async close() {},
          };
        },
        async getFile() {
          return fakeFiles.get(fileName) || new File(['stored-video'], fileName, { type: 'video/mp4' });
        },
        kind: 'file',
      };
    },
    async *entries() {
      for (const [fileName, file] of fakeFiles) {
        yield [fileName, {
          kind: 'file',
          async getFile() { return file; },
        }];
      }
    },
  };
  const fakeRoot = {
    async getDirectoryHandle() { return fakeDirectory; },
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => fakeRoot } },
  });
  const { migrateProjectVideosToOPFS } = await import(
    `${pathToFileURL(storageOutputFile).href}?migration-test=${Date.now()}`
  );
  const migrationFailureUrl = 'https://example.com/migration-failure.mp4';
  let migrationFetches = 0;
  globalThis.fetch = async () => {
    migrationFetches += 1;
    throw new TypeError('Failed to fetch');
  };
  const skippedMigration = await migrateProjectVideosToOPFS({
    id: 'episode-1',
    projectId: 'project-1',
    shots: [{
      id: 'shot-1',
      sceneId: 'scene-1',
      interval: {
        id: 'interval-1',
        startKeyframeId: '',
        endKeyframeId: '',
        duration: 8,
        motionStrength: 5,
        status: 'completed',
        videoUrl: migrationFailureUrl,
        videoDownloadFailure: { url: migrationFailureUrl, attempts: 3 },
      },
    }],
  });
  assert.equal(migrationFetches, 0);
  assert.equal(skippedMigration.changed, true);
  assert.deepEqual(skippedMigration.project.shots[0].interval.videoDownloadFailures, [
    { url: migrationFailureUrl, attempts: 3 },
  ]);

  let retryMigrationFetches = 0;
  console.warn = () => undefined;
  globalThis.fetch = async () => {
    retryMigrationFetches += 1;
    throw new TypeError('Failed to fetch');
  };
  const retriedMigration = await migrateProjectVideosToOPFS({
    id: 'episode-1-retry',
    projectId: 'project-1',
    shots: [{
      id: 'shot-1-retry',
      sceneId: 'scene-1',
      interval: {
        id: 'interval-1-retry',
        startKeyframeId: '',
        endKeyframeId: '',
        duration: 8,
        motionStrength: 5,
        status: 'completed',
        videoUrl: migrationFailureUrl,
        videoDownloadFailure: { url: migrationFailureUrl, attempts: 3 },
      },
    }],
  }, { retryFailedDownloads: true });
  assert.equal(retryMigrationFetches > 0, true);
  assert.deepEqual(retriedMigration.project.shots[0].interval.videoDownloadFailure, {
    url: migrationFailureUrl,
    attempts: 3,
  });
  assert.deepEqual(retriedMigration.project.shots[0].interval.videoDownloadFailures, [
    { url: migrationFailureUrl, attempts: 3 },
  ]);

  let skippedHistoryFetches = 0;
  globalThis.fetch = async () => {
    skippedHistoryFetches += 1;
    throw new TypeError('History download must be skipped');
  };
  const skippedHistoryMigration = await migrateProjectVideosToOPFS({
    id: 'episode-history-skip',
    projectId: 'project-1',
    shots: [{
      id: 'shot-history-skip',
      sceneId: 'scene-1',
      interval: {
        id: 'interval-history-skip',
        startKeyframeId: '',
        endKeyframeId: '',
        duration: 8,
        motionStrength: 5,
        status: 'completed',
        videoUrl: 'opfs://video/current.mp4',
        videoUrlHistory: [migrationFailureUrl],
        videoDownloadFailures: [{ url: migrationFailureUrl, attempts: 3 }],
      },
    }],
  });
  assert.equal(skippedHistoryFetches, 0);
  assert.equal(skippedHistoryMigration.changed, false);

  globalThis.fetch = async () => videoResponse('migrated-video');
  const recoveredMigration = await migrateProjectVideosToOPFS({
    id: 'episode-2',
    projectId: 'project-1',
    shots: [{
      id: 'shot-2',
      sceneId: 'scene-1',
      interval: {
        id: 'interval-2',
        startKeyframeId: '',
        endKeyframeId: '',
        duration: 8,
        motionStrength: 5,
        status: 'completed',
        videoUrl: 'https://example.com/recovered-migration.mp4',
        videoDownloadFailure: {
          url: 'https://example.com/recovered-migration.mp4',
          attempts: 3,
        },
      },
    }],
  }, { retryFailedDownloads: true });
  assert.equal(recoveredMigration.project.shots[0].interval.videoDownloadFailure, undefined);
  assert.match(recoveredMigration.project.shots[0].interval.videoUrl, /^opfs:\/\/video\//);
  console.warn = originalWarn;
  if (originalNavigator === undefined) {
    delete globalThis.navigator;
  } else {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: originalNavigator });
  }

  await build({
    entryPoints: [path.resolve('services/ai/video/providers/openaiAsyncBase.ts')],
    outfile: openAiOutputFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    define: { 'import.meta.env': '{}' },
    plugins: [{
      name: 'stub-openai-video-dependencies',
      setup(buildApi) {
        buildApi.onResolve({ filter: /^\.\.\/\.\.\/apiCore$/ }, () => ({
          path: 'api-core-stub',
          namespace: 'test-stub',
        }));
        buildApi.onResolve({ filter: /^\.\.\/shared$/ }, () => ({
          path: 'shared-stub',
          namespace: 'test-stub',
        }));
        buildApi.onLoad({ filter: /.*/, namespace: 'test-stub' }, (args) => {
          if (args.path === 'api-core-stub') {
            return {
              contents: `
                export const fitImageToSizeWithoutCropping = async (value) => value;
                export const getSoraVideoSize = () => '1280x720';
              `,
              loader: 'js',
            };
          }
          return {
            contents: `
              export const ASYNC_VIDEO_CREATE_TIMEOUT_MS = 1000;
              export const ASYNC_VIDEO_DOWNLOAD_TIMEOUT_MS = 1000;
              export const ASYNC_VIDEO_POLL_INTERVAL_MS = 0;
              export const ASYNC_VIDEO_STATUS_TIMEOUT_MS = 1000;
              export const ASYNC_VIDEO_TOTAL_TIMEOUT_MS = 1000;
              export const ASYNC_VIDEO_TOTAL_TIMEOUT_MINUTES = 1;
              export const extractVideoErrorMessage = (data, fallback) => data?.error?.message || fallback;
              export const extractVideoUrlFromTaskPayload = () => null;
              export const fetchWithTimeout = async (...args) => globalThis.__openAiFetchWithTimeout
                ? globalThis.__openAiFetchWithTimeout(...args)
                : new Response(JSON.stringify({ status: 'completed', id: 'video_test' }), { headers: { 'content-type': 'application/json' } });
              export const isRetryablePollingError = () => false;
              export const normalizeGatewayVideoTaskStatus = () => { throw new Error('Gateway normalization is not expected in legacy download tests.'); };
              export const resolveAsyncVideoTotalTimeoutMs = () => ASYNC_VIDEO_TOTAL_TIMEOUT_MS;
              export const safeJsonParse = (response) => response.json();
              export const sleep = async () => undefined;
              export const toFriendlyVideoErrorMessage = (message) => message;
              export const tv = (key) => key;
            `,
            loader: 'js',
          };
        });
      },
    }],
  });

  const { generateOpenAiAsyncVideo, pollAndDownloadOpenAiAsyncVideo } = await import(
    `${pathToFileURL(openAiOutputFile).href}?test=${Date.now()}`
  );
  globalThis.__openAiFetchWithTimeout = async () => new Response(
    'upstream proxy unavailable',
    { status: 502, headers: { 'content-type': 'text/plain' } },
  );
  try {
    await assert.rejects(
      () => generateOpenAiAsyncVideo(
        {
          prompt: 'test prompt',
          aspectRatio: '16:9',
          duration: 30,
          preparedReferenceImages: [],
          apiBase: 'https://api.example.com',
          apiKey: 'test-key',
          requestModel: 'bigbanana-2.5',
          resolvedVideoModelId: 'bigbanana-2.5',
        },
        {
          defaultModel: 'bigbanana-2.5',
          label: 'bigbanana-test',
          supportsEndFrame: false,
          useReferenceArray: true,
        },
      ),
      /upstream proxy unavailable/,
    );
  } finally {
    delete globalThis.__openAiFetchWithTimeout;
  }
  const originalFileReader = globalThis.FileReader;
  let contentFetches = 0;
  globalThis.fetch = async () => {
    contentFetches += 1;
    return contentFetches === 1 ? videoResponse('') : videoResponse('valid-openai-video');
  };
  globalThis.FileReader = class TestFileReader {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buffer) => {
        this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onloadend?.();
      }).catch(() => this.onerror?.());
    }
  };
  try {
    const result = await pollAndDownloadOpenAiAsyncVideo(
      { apiBase: 'https://api.example.com', apiKey: 'test-key' },
      'test-model',
      'task_test',
    );
    assert.equal(result, 'data:video/mp4;base64,dmFsaWQtb3BlbmFpLXZpZGVv');
    assert.equal(contentFetches, 2);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.FileReader = originalFileReader;
  }

  contentFetches = 0;
  globalThis.fetch = async () => {
    contentFetches += 1;
    return videoResponse('upstream unavailable', 503);
  };
  try {
    await assert.rejects(
      () => pollAndDownloadOpenAiAsyncVideo(
        { apiBase: 'https://api.example.com', apiKey: 'test-key' },
        'test-model',
        'task_failed_download',
      ),
      (error) =>
        error?.name === 'VideoDownloadError' &&
        error.sourceUrl === 'https://api.example.com/v1/videos/video_test/content' &&
        error.attempts === 3,
    );
    assert.equal(contentFetches, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }

  await build({
    entryPoints: [path.resolve('services/adapters/videoAdapter.ts')],
    outfile: adapterOutputFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    define: { 'import.meta.env': '{}' },
    plugins: [{
      name: 'stub-video-adapter-dependencies',
      setup(buildApi) {
        buildApi.onResolve({ filter: /^\.\.\/ai\/videoService$/ }, () => ({
          path: 'video-service-stub',
          namespace: 'adapter-test-stub',
        }));
        buildApi.onResolve({ filter: /^\.\.\/modelRegistry$/ }, () => ({
          path: 'model-registry-stub',
          namespace: 'adapter-test-stub',
        }));
        buildApi.onLoad({ filter: /.*/, namespace: 'adapter-test-stub' }, (args) => ({
          contents: args.path === 'video-service-stub'
            ? 'export const generateVideo = async () => "https://example.com/legacy-adapter.mp4";'
            : 'export const getPreferredVideoModel = () => undefined;',
          loader: 'js',
        }));
      },
    }],
  });
  const { callVideoApi } = await import(`${pathToFileURL(adapterOutputFile).href}?test=${Date.now()}`);
  globalThis.fetch = async () => videoResponse('legacy-adapter-video');
  globalThis.FileReader = class TestFileReader {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buffer) => {
        this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onloadend?.();
      }).catch(() => this.onerror?.());
    }
  };
  try {
    const adapterResult = await callVideoApi({ prompt: 'test' });
    assert.equal(adapterResult, 'data:video/mp4;base64,bGVnYWN5LWFkYXB0ZXItdmlkZW8=');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.FileReader = originalFileReader;
  }

  console.log('Video download retry regression tests passed.');
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createJianyingApp } from '../server/jianyingApiCore.mjs';

const temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'bigbanana-jianying-test-'));
const outputFile = path.join(temporaryDirectory, 'jianyingMediaResolver.mjs');
const originalDraftRoot = process.env.JIANYING_DRAFT_ROOT;

try {
  await build({
    entryPoints: [path.resolve('services/jianyingMediaResolver.ts')],
    outfile: outputFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
  });

  const {
    isMissingMediaSourceError,
    MediaSourceResolutionError,
    resolveFirstAvailableMediaSource,
  } = await import(`${pathToFileURL(outputFile).href}?test=${Date.now()}`);

  const attempts = [];
  const missingFile = Object.assign(new Error('File was removed.'), { name: 'NotFoundError' });
  const fallback = await resolveFirstAvailableMediaSource(
    ['opfs://video/missing.mp4', 'opfs://video/missing.mp4', 'data:video/mp4;base64,AAAA'],
    async (source) => {
      attempts.push(source);
      if (source.startsWith('opfs:')) throw missingFile;
      return { size: 4 };
    },
  );
  assert.equal(fallback.source, 'data:video/mp4;base64,AAAA');
  assert.equal(fallback.value.size, 4);
  assert.equal(fallback.failures.length, 1);
  assert.equal(isMissingMediaSourceError(fallback.failures[0].error), true);
  assert.deepEqual(attempts, ['opfs://video/missing.mp4', 'data:video/mp4;base64,AAAA']);

  await assert.rejects(
    () => resolveFirstAvailableMediaSource(
      ['opfs://video/first.mp4', 'https://example.invalid/video.mp4'],
      async () => { throw missingFile; },
    ),
    (error) => error instanceof MediaSourceResolutionError && error.failures.length === 2,
  );

  let abortAttempts = 0;
  const aborted = Object.assign(new Error('Export cancelled.'), { name: 'AbortError' });
  await assert.rejects(
    () => resolveFirstAvailableMediaSource(
      ['first', 'second'],
      async () => {
        abortAttempts += 1;
        throw aborted;
      },
    ),
    (error) => error === aborted,
  );
  assert.equal(abortAttempts, 1);

  console.log('Jianying media resolver regression tests passed.');

  const draftRoot = path.join(temporaryDirectory, '草稿目录');
  process.env.JIANYING_DRAFT_ROOT = draftRoot;
  const existing = path.join(draftRoot, '第 1 集');
  await mkdir(existing, { recursive: true });
  await writeFile(path.join(existing, 'keep.txt'), 'existing draft');
  const server = createJianyingApp().listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const media = Buffer.from('a test video fixture');
    const payload = {
      draftName: '第 1 集',
      draftInfo: {
        name: '第 1 集', duration: 1_000_000, canvas_config: { width: 1280, height: 720 },
        materials: { videos: [{ id: 'clip', duration: 1_000_000 }], audios: [] },
        tracks: [{ type: 'video', segments: [{
          material_id: 'clip', target_timerange: { start: 0, duration: 1_000_000 },
          source_timerange: { start: 0, duration: 1_000_000 },
        }] }],
      },
      media: [{ materialId: 'clip', fileName: '验收.mp4', kind: 'video', mimeType: 'video/mp4', data: media.toString('base64') }],
    };
    const send = () => fetch(`http://127.0.0.1:${server.address().port}/api/jianying/export`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    const results = await Promise.all([send(), send()].map(async response => {
      const result = await response;
      const data = await result.json();
      assert.equal(result.status, 200, JSON.stringify(data));
      return data;
    }));
    assert.deepEqual(results.map(row => row.draftName).sort(), ['第 1 集_1', '第 1 集_2']);
    assert.equal(await readFile(path.join(existing, 'keep.txt'), 'utf8'), 'existing draft');
    for (const { draftPath, files } of results) {
      assert.deepEqual((await readdir(draftPath)).sort(), [...files, 'media'].sort());
      const info = JSON.parse(await readFile(path.join(draftPath, 'draft_info.json'), 'utf8'));
      const meta = JSON.parse(await readFile(path.join(draftPath, 'draft_meta_info.json'), 'utf8'));
      assert.equal(meta.draft_fold_path, draftPath);
      assert.equal(meta.draft_root_path, draftRoot);
      assert.equal(path.dirname(info.materials.videos[0].path), path.join(draftPath, 'media'));
      assert.deepEqual(await readFile(info.materials.videos[0].path), media);
    }
    console.log('Jianying concurrent exports wrote two complete drafts and preserved the existing directory.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
} finally {
  if (originalDraftRoot === undefined) delete process.env.JIANYING_DRAFT_ROOT;
  else process.env.JIANYING_DRAFT_ROOT = originalDraftRoot;
  await rm(temporaryDirectory, { recursive: true, force: true });
}

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import JavaScriptObfuscator from 'javascript-obfuscator';

const ROOT = process.cwd();
const OUTPUT_DIR = path.join(ROOT, '.protected-server');

const ENTRIES = {
  'cutos-api': 'server/cutosApiServer.mjs',
  'media-proxy': 'server/mediaProxyServer.mjs',
  'new-api-proxy': 'server/newApiProxyServer.mjs',
};

const OBFUSCATION_OPTIONS = {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.25,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  sourceMap: false,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.75,
  target: 'node',
};

const requestedEntries = process.argv.slice(2);
const entryNames = requestedEntries.length > 0 ? requestedEntries : Object.keys(ENTRIES);
const invalidEntries = entryNames.filter((entryName) => !(entryName in ENTRIES));

if (invalidEntries.length > 0) {
  throw new Error(
    `Unknown server entry: ${invalidEntries.join(', ')}. Expected one of: ${Object.keys(ENTRIES).join(', ')}`
  );
}

const buildEntry = async (entryName) => {
  const result = await build({
    entryPoints: [path.join(ROOT, ENTRIES[entryName])],
    bundle: true,
    format: 'cjs',
    legalComments: 'none',
    minify: true,
    packages: 'external',
    platform: 'node',
    sourcemap: false,
    target: 'node20',
    write: false,
  });

  const bundledCode = result.outputFiles[0]?.text;
  if (!bundledCode) {
    throw new Error(`No bundled output was produced for ${entryName}.`);
  }

  const protectedCode = JavaScriptObfuscator.obfuscate(
    bundledCode,
    OBFUSCATION_OPTIONS
  ).getObfuscatedCode();
  const outputPath = path.join(OUTPUT_DIR, `${entryName}.cjs`);

  await writeFile(outputPath, protectedCode, 'utf8');
  console.log(`Protected ${ENTRIES[entryName]} -> ${path.relative(ROOT, outputPath)}`);
};

const main = async () => {
  await rm(OUTPUT_DIR, { recursive: true, force: true });
  await mkdir(OUTPUT_DIR, { recursive: true });

  for (const entryName of entryNames) {
    await buildEntry(entryName);
  }
};

main().catch((error) => {
  console.error('Server protection build failed:', error);
  process.exitCode = 1;
});
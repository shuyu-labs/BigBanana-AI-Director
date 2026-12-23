#!/usr/bin/env node
// 构建并发布多架构官方镜像（linux/amd64 + linux/arm64）。
// 用法:
//   node scripts/build-multiarch-images.mjs <version> --push
//   node scripts/build-multiarch-images.mjs <version> --platform linux/amd64,linux/arm64 --push
// 发布前请先执行 docker login registry.cn-hangzhou.aliyuncs.com。
import { spawnSync } from 'node:child_process';

const REGISTRY =
  process.env.BIGBANANA_REGISTRY ||
  'registry.cn-hangzhou.aliyuncs.com/tree456/bigbanana-ai-director';

const rawArgs = process.argv.slice(2);
const push = rawArgs.includes('--push');

let platformArg = '';
for (let i = 0; i < rawArgs.length; i += 1) {
  if (rawArgs[i] === '--platform') {
    platformArg = rawArgs[i + 1] || '';
    i += 1;
  }
}

const platforms =
  platformArg || process.env.BIGBANANA_PLATFORMS || 'linux/amd64,linux/arm64';

let version = '';
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === '--platform') {
    i += 1;
    continue;
  }
  if (arg.startsWith('--')) continue;
  version = arg;
}

if (!version) {
  console.error(
    'Usage: node scripts/build-multiarch-images.mjs <version> [--push] [--platform linux/amd64,linux/arm64]'
  );
  console.error('Example: node scripts/build-multiarch-images.mjs 3.5.1 --push');
  process.exit(1);
}

const images = [
  ['Dockerfile', `web-${version}`],
  ['Dockerfile.media-proxy', `media-${version}`],
  ['Dockerfile.new-api-proxy', `newapi-${version}`],
  ['Dockerfile.cutos-api', `cutos-${version}`],
];

for (const [dockerfile, tag] of images) {
  const args = [
    'buildx',
    'build',
    '--platform',
    platforms,
    '-f',
    dockerfile,
    '-t',
    `${REGISTRY}:${tag}`,
  ];
  if (push) args.push('--push');
  args.push('.');

  console.log(`\n> docker ${args.join(' ')}`);
  const result = spawnSync('docker', args, { stdio: 'inherit' });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (!push) {
  console.log(
    '\nBuild completed without --push. Re-run with --push to publish multi-arch images.'
  );
}

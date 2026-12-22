import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [linksSource, landingSource, landingEnSource, componentSource] = await Promise.all([
  readFile(new URL('../constants/links.ts', import.meta.url), 'utf8'),
  readFile(new URL('../locales/zh/landing.json', import.meta.url), 'utf8'),
  readFile(new URL('../locales/en/landing.json', import.meta.url), 'utf8'),
  readFile(new URL('../components/MarketingLanding.tsx', import.meta.url), 'utf8'),
]);

const zh = JSON.parse(landingSource);
const en = JSON.parse(landingEnSource);

assert.match(linksSource, /BEGINNER_COURSE_URL/);
assert.match(linksSource, /flowus\.cn\/share\/d4cc435a-bbe7-41ba-93d3-f15670203fdc\?code=210JV0/);
assert.equal(zh.beginnerCourseBadge, '第一次做 AI 漫剧？');
assert.equal(zh.beginnerCourseCta, '购买课程');
assert.equal(zh.beginnerCourseSecondaryCta, '我已经会了，进入工作台');
assert.equal(en.beginnerCourseBadge, 'New to AI motion comics?');
assert.equal(en.beginnerCourseCta, 'Buy the course');
assert.equal(en.beginnerCourseSecondaryCta, 'I already know the basics');
assert.match(componentSource, /BEGINNER_COURSE_URL/);
assert.match(componentSource, /landing:beginnerCourseCta/);
assert.match(componentSource, /href=\{INFINITE_CANVAS_URL\}/);
assert.match(componentSource, /landing:openInfiniteCanvas/);
assert.doesNotMatch(componentSource, /landing:infiniteCanvasDescription/);

console.log('Course promotion contract passed.');

import test from 'node:test';
import assert from 'node:assert/strict';
import { isMarkdownSource } from '../out/markdown/sourceFile.js';

/**
 * Markdown 源文件判定(纯函数)单测:
 * 覆盖 #13 的核心场景——.md 文件被其他扩展注册为 skill 等语言时仍应命中,
 * 语言 ID 兜底覆盖无后缀的 untitled Markdown。
 */

test('skill 语言的 .md 文件命中(扩展名优先,#13 主场景)', () => {
  assert.equal(isMarkdownSource('/repo/.claude/skills/commit/SKILL.md', 'skill'), true);
  assert.equal(isMarkdownSource('/repo/README.MD', ''), true);
});

test('正常 markdown 语言命中(语言 ID 兜底)', () => {
  assert.equal(isMarkdownSource('/repo/test/fixtures/sample-readme.md', 'markdown'), true);
});

test('无后缀的 untitled Markdown 靠语言 ID 兜底命中', () => {
  assert.equal(isMarkdownSource('Untitled-1', 'markdown'), true);
});

test('非 Markdown 文件不命中', () => {
  assert.equal(isMarkdownSource('/repo/src/extension.ts', 'typescript'), false);
  assert.equal(isMarkdownSource('/repo/README.md.txt', 'plaintext'), false);
  assert.equal(isMarkdownSource('/repo/notes.mdx', 'markdown-yaml'), false);
});

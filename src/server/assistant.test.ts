import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiAnswer, type AssistantContext } from './assistant.ts';

const ctx: AssistantContext = { lang: 'fr', time: '18 h 00', congestion: 70, hotspots: [], reports: [], from: 'Gombe' };

test('Gemini: asks a light model with thinking off, then without that setting, then Flash; keeps only the answer text', async () => {
  const seen: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const b = JSON.parse(String(init?.body));
    const m = String(url).match(/models\/([^:]+):/)![1];
    seen.push(`${m} ${b.generationConfig.thinkingConfig?.thinkingLevel ?? 'default'}`);
    if (m === 'gemini-flash-lite-latest') return new Response('{"error":{"code":503}}', { status: 503 });
    if (b.generationConfig.thinkingConfig) return new Response('{"error":{"code":400}}', { status: 400 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: 'Ça roule à Gombe.' }] } }] }), { status: 200 });
  }) as typeof fetch;
  const saved = process.env.GEMINI_MODEL; delete process.env.GEMINI_MODEL;
  const warn = console.warn; console.warn = () => {};
  try {
    assert.equal(await geminiAnswer('ça bloque ?', ctx, 'k'), 'Ça roule à Gombe.');
    assert.deepEqual(seen, ['gemini-flash-lite-latest minimal', 'gemini-flash-lite-latest low', 'gemini-flash-lite-latest default', 'gemini-flash-latest low', 'gemini-flash-latest default']);
    // The next question starts with the way that worked.
    seen.length = 0; await geminiAnswer('encore ?', ctx, 'k');
    assert.deepEqual(seen, ['gemini-flash-latest default']);
  } finally { globalThis.fetch = real; console.warn = warn; if (saved) process.env.GEMINI_MODEL = saved; }
});

test('Gemini: a billing or key error stops at once and falls back to the built-in answer', async () => {
  let calls = 0;
  const real = globalThis.fetch;
  globalThis.fetch = (async () => { calls++; return new Response('{"error":{"code":402}}', { status: 402 }); }) as typeof fetch;
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(await geminiAnswer('ça bloque ?', ctx, 'k'), null); assert.equal(calls, 1); }
  finally { globalThis.fetch = real; console.warn = warn; }
});

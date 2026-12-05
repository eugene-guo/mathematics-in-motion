#!/usr/bin/env node
/**
 * Turns the picked raw takes into what the keyless copy plays:
 *   client/public/coach/moments.json   (prompt, transcript and screen actions on the audio clock)
 *   client/public/coach/<id>.m4a       (Gemini's voice, AAC mono)
 * and a review folder with every take for Eugene to compare.
 *
 *   MIM_RAW=<raw takes> MIM_REVIEW=<review folder> node buildMoments.mjs picks.json
 *
 * picks.json: { "<moment id>": <take number>, ... }
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Raw takes from recordCoach.mts, and a folder for the side-by-side review page.
const RAW = process.env.MIM_RAW || path.resolve('out');
const REVIEW_OUT = process.env.MIM_REVIEW || path.resolve('review');
const COACH_OUT = path.join(REPO, 'client/public/coach');
const ORDER = ['predict', 'capture', 'project', 'cluster', 'construct', 'explain', 'experiment', 'reflect'];

const picksFile = process.argv[2];
const picksRaw = picksFile ? JSON.parse(fs.readFileSync(picksFile, "utf8")) : {};
const picks = picksRaw.picks ?? picksRaw;

/**
 * Join-safe transcript chunks, edited only for punctuation:
 * a space after a sentence end that runs into the next word ("together.Think"),
 * and no dashes (his voice rules apply to text shown on his site): a dash before
 * a question word starts a new sentence, any other dash becomes a comma.
 */
const SEP = '\u0000';
function cleanChunks(chunks) {
  let joined = chunks.map((c) => c.text).join(SEP);
  joined = joined.replace(/([.!?])(\u0000?)(?=[A-Z])/g, '$1$2 ');
  joined = joined.replace(
    /\s*[—–]\s*(\u0000?)\s*(what|does|do|did|how|why|is|are|can|where|when|which|who)\b/gi,
    (_m, sep, w) => `.${sep} ${w[0].toUpperCase()}${w.slice(1)}`,
  );
  joined = joined.replace(/\s*[—–]\s*(\u0000?)\s*/g, (_m, sep) => `,${sep} `);
  const texts = joined.split(SEP);
  const out = chunks.map((c, i) => ({ t: Math.round(c.atSec * 100) / 100, text: texts[i] }));
  if (out.length) out[0].text = out[0].text.replace(/^\s+/, '');
  return out;
}

function screenActions(rec) {
  const first = rec.firstAudioWallMs ?? 0;
  return rec.toolCalls
    .filter((tc) => tc.result.ok && tc.call.name !== 'record_assessment_signal')
    .map((tc) => ({ t: Math.max(0, Math.round((tc.wallMs - first) / 10) / 100), call: tc.call }));
}

function toM4a(wav, out) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', out]);
}

function loadTakes(id) {
  const dir = path.join(RAW, id);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^take\d+\.json$/.test(f))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .sort((a, b) => a.take - b.take);
}

const ids = fs.existsSync(RAW)
  ? fs.readdirSync(RAW).filter((d) => fs.statSync(path.join(RAW, d)).isDirectory())
  : [];
ids.sort((a, b) => {
  const [sa, na] = a.split('-');
  const [sb, nb] = b.split('-');
  return ORDER.indexOf(sa) - ORDER.indexOf(sb) || Number(na) - Number(nb);
});

// 1. Review folder: every take, as m4a, plus data for the review page.
fs.mkdirSync(path.join(REVIEW_OUT, 'audio'), { recursive: true });
const review = [];
for (const id of ids) {
  for (const rec of loadTakes(id)) {
    const wav = path.join(RAW, id, `take${rec.take}.wav`);
    const audioName = `${id}-t${rec.take}.m4a`;
    if (fs.existsSync(wav)) {
      const out = path.join(REVIEW_OUT, 'audio', audioName);
      if (!fs.existsSync(out)) toM4a(wav, out);
    }
    const full = cleanChunks(rec.transcript).map((c) => c.text).join('').trim();
    review.push({
      id,
      stage: rec.stage,
      prompt: rec.prompt,
      take: rec.take,
      audio: fs.existsSync(wav) ? `audio/${audioName}` : null,
      audioSec: Math.round(rec.audioSec * 10) / 10,
      transcript: full,
      rawTranscript: rec.transcript.map((c) => c.text).join(''),
      tools: rec.toolCalls.map((tc) => ({ name: tc.call.name, args: tc.call.args, ok: tc.result.ok, summary: tc.result.summary })),
      finished: rec.events.some((e) => e.kind === 'turnComplete'),
      errors: rec.errors,
      picked: picks[id] === rec.take,
    });
  }
}
fs.writeFileSync(path.join(REVIEW_OUT, 'takes.json'), JSON.stringify(review, null, 2));

// 2. The copy's files, for picked takes only.
fs.mkdirSync(COACH_OUT, { recursive: true });
const moments = [];
let recordedOn = '';
let model = '';
let voice = '';
for (const id of ids) {
  const take = picks[id];
  if (!take) continue;
  const rec = loadTakes(id).find((r) => r.take === take);
  if (!rec) throw new Error(`No take ${take} for ${id}`);
  const wav = path.join(RAW, id, `take${take}.wav`);
  toM4a(wav, path.join(COACH_OUT, `${id}.m4a`));
  moments.push({
    id,
    stage: rec.stage,
    prompt: rec.prompt,
    audio: `coach/${id}.m4a`,
    durationSec: Math.round(rec.audioSec * 100) / 100,
    transcript: cleanChunks(rec.transcript),
    tools: screenActions(rec),
  });
  recordedOn = new Date(rec.recordedAtIso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Singapore',
  });
  model = String(rec.model).replace(/^models\//, '');
  voice = rec.voice;
}
if (moments.length) {
  fs.writeFileSync(
    path.join(COACH_OUT, 'moments.json'),
    JSON.stringify({ recordedOn, model, voice, moments }, null, 2),
  );
}
console.log(`review takes: ${review.length}; copy moments: ${moments.length}`);

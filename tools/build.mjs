// Turns originals/ into what the app streams: videos/, thumbnails/, catalog.json and CREDITS.md.
//   node tools/build.mjs             needs every original
//   node tools/build.mjs --partial   uses the originals that are there (for testing)
// Needs ffmpeg and ffprobe. Finished videos are not converted again.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { accounts, videos } from './content.mjs';

const run = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const partial = process.argv.includes('--partial');
const sources = new Map(JSON.parse(readFileSync(join(root, 'tools/sources.json'), 'utf8')).map((s) => [s.file, s]));

// ---------- Check the content first ----------
const names = new Set(accounts.map((a) => a.username));
const problems = [];
if (names.size !== accounts.length) problems.push('duplicate account');
if (new Set(videos.map((v) => v.file)).size !== videos.length) problems.push('duplicate video');
for (const a of accounts) {
  if (!/^[a-z0-9_.]{3,24}$/.test(a.username)) problems.push(`bad username ${a.username}`);
  if (!videos.some((v) => v.account === a.username)) problems.push(`no video for ${a.username}`);
}
for (const v of videos) {
  if (!names.has(v.account)) problems.push(`unknown account ${v.account}`);
  if (!sources.has(v.file)) problems.push(`no source for ${v.file}`);
}
if (problems.length) throw new Error(problems.join('\n'));

const ready = videos.filter((v) => existsSync(join(root, 'originals', v.file)));
if (ready.length < videos.length && !partial) {
  throw new Error(`Missing originals:\n${videos.filter((v) => !ready.includes(v)).map((v) => v.file).join('\n')}`);
}

// ---------- Convert ----------
for (const dir of ['videos', 'thumbnails']) mkdirSync(join(root, dir), { recursive: true });
const idOf = (file) => file.replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-').replace(/-+$/, '');
const probe = async (path) =>
  JSON.parse((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', path])).stdout);

/** Where the first black gap in the opening seconds ends, or 0 when there is none. */
async function endOfCard(path) {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-t', '15', '-i', path, '-vf', 'blackdetect=d=0.4:pix_th=0.08', '-an', '-f', 'null', '-']);
  const gap = /black_start:([\d.]+) black_end:([\d.]+)/.exec(stderr);
  return gap && Number(gap[1]) > 0.5 && Number(gap[2]) < 14 ? Number(gap[2]) : 0;
}

const warnings = [];

async function convert(v) {
  const id = idOf(v.file);
  const input = join(root, 'originals', v.file);
  const video = join(root, 'videos', `${id}.mp4`);
  const thumb = join(root, 'thumbnails', `${id}.jpg`);
  if (!existsSync(video)) {
    const temp = join(root, 'videos', `${id}.part.mp4`);
    const cardEnd = await endOfCard(input);
    if (v.skipCard && !cardEnd) throw new Error(`${v.file}: the title card was not found. Check the start of the video by hand.`);
    if (!v.skipCard && cardEnd) warnings.push(`${v.file}: black gap until ${cardEnd}s. Is there a title card before it?`);
    await run('ffmpeg', [
      '-y', '-v', 'error', ...(v.skipCard ? ['-ss', String(cardEnd)] : []), '-i', input, '-map', '0:v:0', ...(v.mute ? ['-an'] : ['-map', '0:a:0?', '-c:a', 'aac', '-b:a', '96k', '-ac', '2']),
      // Square pixels, at most 1280 on the long side, even sizes, at most 30 fps: plays on every phone.
      '-vf', "scale='trunc(iw*sar/2)*2':ih,setsar=1,scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-fpsmax', '30', '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '25',
      '-maxrate', '1500k', '-bufsize', '3000k', '-threads', '3', '-map_metadata', '-1', '-movflags', '+faststart', temp,
    ], { maxBuffer: 1 << 24 });
    renameSync(temp, video);
  }
  const info = await probe(video);
  const seconds = Number(info.format.duration);
  if (!existsSync(thumb)) {
    await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(seconds * (v.coverAt ?? 0.3)), '-i', video, '-vf', "thumbnail=60,scale='min(540,iw)':-2", '-frames:v', '1', '-q:v', '4', thumb]);
  }
  const { width, height } = info.streams.find((s) => s.codec_type === 'video');
  return { id, seconds, width, height, bytes: statSync(video).size, sound: info.streams.some((s) => s.codec_type === 'audio') };
}

const results = new Map();
let next = 0;
await Promise.all(
  [0, 1].map(async () => {
    while (next < ready.length) {
      const v = ready[next++];
      results.set(v, await convert(v));
    }
  }),
);

// ---------- Catalog and credits ----------
const CATEGORY = Object.fromEntries(
  Object.entries({
    environment: ['munakh.bebasata', 'awasef', 'tabaqat.ozone', 'taqs.alard', 'jaleed.qutb', 'nazra.madar'],
    health: ['jism.fadaa', 'hayat.mahatta'],
    technology: ['ajniha.tayaran', 'robotat.bahr', 'handasat.sawarikh', 'taqniya.nas', 'ikhtibarat', 'qamar.europa'],
  }).flatMap(([category, names]) => names.map((name) => [name, category])),
);

/** Splits a caption into a headline (its first sentence) and the rest, for the app's separate fields. */
function headline(caption, credit) {
  const [body, ...tags] = caption.split(/(?=#)/);
  const end = [...body.matchAll(/[.؟!:](?=\s)|،(?=\s)/g)].map((m) => m.index).find((i) => i >= 14 && i <= 95);
  const first = (end === undefined ? body : body.slice(0, body[end] === '؟' || body[end] === '!' ? end + 1 : end)).trim();
  const title = first.length <= 100 ? first : `${first.slice(0, 98).replace(/\s+\S*$/, '')}…`;
  const rest = end === undefined ? (first.length <= 100 ? '' : body.trim()) : body.slice(end + 1).trim();
  return { title, text: [rest, tags.join('').trim(), `المصدر: ${credit}`].filter(Boolean).join('\n') };
}

const START = Date.parse('2026-12-24T12:00:00Z');
const catalog = {
  accounts: accounts.filter((a) => ready.some((v) => v.account === a.username)),
  videos: ready.map((v) => {
    const r = results.get(v);
    return {
      id: r.id,
      account: v.account,
      video: `videos/${r.id}.mp4`,
      thumbnail: `thumbnails/${r.id}.jpg`,
      caption: `${v.caption}\nالمصدر: ${sources.get(v.file).credit}`,
      ...headline(v.caption, sources.get(v.file).credit),
      category: CATEGORY[v.account] ?? 'science',
      sourceUrl: sources.get(v.file).page,
      durationMs: Math.round(r.seconds * 1000),
      createdAt: START - videos.indexOf(v) * 3 * 3_600_000, // Posted three hours apart.
    };
  }),
};
const version = createHash('sha256').update(JSON.stringify(catalog)).digest('hex').slice(0, 12);
writeFileSync(join(root, 'catalog.json'), JSON.stringify({ version, ...catalog }, null, 1) + '\n');

const credits = ready.map((v) => {
  const s = sources.get(v.file);
  const licence = s.licenceUrl ? `[${s.licence}](${s.licenceUrl})` : s.licence;
  return `| [${results.get(v).id}](videos/${results.get(v).id}.mp4) | ${s.title.replace(/\|/g, '–')} | ${s.author} | ${licence} | [link](${s.page}) |`;
});
writeFileSync(
  join(root, 'CREDITS.md'),
  `# Credits\n\nAll videos were converted to MP4 and made smaller, and some had their sound removed. Adapted versions of CC BY-SA videos are shared under the same licence.\n\nNASA does not endorse this project. The accounts that post these videos in the app are fictional.\n\n| File | Title | Author | Licence | Source |\n|---|---|---|---|---|\n${credits.join('\n')}\n`,
);

const all = [...results.values()];
console.log(`videos ${ready.length}/${videos.length}, accounts ${catalog.accounts.length}/${accounts.length}, ${(all.reduce((s, r) => s + r.bytes, 0) / 1e6).toFixed(0)} MB, largest ${(Math.max(...all.map((r) => r.bytes)) / 1e6).toFixed(1)} MB, version ${version}`);
console.log(`no sound: ${ready.filter((v) => !results.get(v).sound).length}, upright: ${all.filter((r) => r.height > r.width).length}, longest caption: ${Math.max(...catalog.videos.map((v) => v.caption.length))}`);
if (warnings.length) console.log(`CHECK BY HAND:\n${warnings.join('\n')}`);

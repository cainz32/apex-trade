/**
 * Converte o MP4 "fragmentado" que o gravador do Chromium (MediaRecorder) gera num MP4 normal:
 * com duração, índice de busca (dá para adiantar/voltar) e "faststart" (o celular toca desde o início
 * e lê o vídeo inteiro). Não recodifica nada: só reorganiza as caixas, então a qualidade é a mesma.
 *
 * Entrada: ftyp, moov (sem amostras, com mvex), e pares moof+mdat.
 * Saída:   ftyp, moov (com stts/stsc/stsz/co64/stss/ctts), mdat com todas as amostras.
 */
const fs = require('node:fs');

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'moof', 'traf', 'mvex', 'udta']);

function readBoxes(buf, start, end, base = 0) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    let header = 8;
    if (size === 1) { size = Number(buf.readBigUInt64BE(p + 8)); header = 16; }
    else if (size === 0) size = end - p;
    if (size < header || p + size > end) break;
    out.push({ type, start: p, end: p + size, body: p + header, abs: base + p });
    p += size;
  }
  return out;
}
const child = (buf, box, type) => readBoxes(buf, box.body, box.end).find((b) => b.type === type);

/** Lê só as caixas do topo do arquivo (sem carregar os mdat na memória). */
function scanTop(fd, fileSize) {
  const out = [];
  const h = Buffer.alloc(16);
  let p = 0;
  while (p + 8 <= fileSize) {
    fs.readSync(fd, h, 0, 16, p);
    let size = h.readUInt32BE(0);
    const type = h.toString('latin1', 4, 8);
    let header = 8;
    if (size === 1) { size = Number(h.readBigUInt64BE(8)); header = 16; }
    else if (size === 0) size = fileSize - p;
    if (size < header) break;
    // Gravação cortada no meio (app fechado): para no último pedaço inteiro.
    if (p + size > fileSize) break;
    out.push({ type, start: p, end: p + size, header });
    p += size;
  }
  return out;
}
const readAt = (fd, start, end) => { const b = Buffer.alloc(end - start); fs.readSync(fd, b, 0, b.length, start); return b; };

function box(type, ...parts) {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0); head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
}
function fullBox(type, version, flags, ...parts) {
  const vf = Buffer.alloc(4); vf.writeUInt32BE(((version & 0xff) << 24) | (flags & 0xffffff), 0);
  return box(type, vf, ...parts);
}
const u32 = (...vals) => { const b = Buffer.alloc(4 * vals.length); vals.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4)); return b; };
const i32 = (...vals) => { const b = Buffer.alloc(4 * vals.length); vals.forEach((v, i) => b.writeInt32BE(v | 0, i * 4)); return b; };

/** Amostras e pedaços (chunks) de cada faixa, lidos dos moof. */
function collect(fd, top, trex) {
  const tracks = new Map(); // id -> { samples: [], chunks: [] }
  const get = (id) => { if (!tracks.has(id)) tracks.set(id, { samples: [], chunks: [] }); return tracks.get(id); };
  for (const m of top) {
    if (m.type !== 'moof') continue;
    const buf = readAt(fd, m.start, m.end);
    const moof = { start: 0, end: buf.length, body: m.header };
    for (const traf of readBoxes(buf, moof.body, moof.end).filter((b) => b.type === 'traf')) {
      const tfhd = child(buf, traf, 'tfhd');
      if (!tfhd) continue;
      const tf = buf.readUInt32BE(tfhd.body) & 0xffffff;
      let q = tfhd.body + 4;
      const id = buf.readUInt32BE(q); q += 4;
      const d = trex.get(id) ?? { duration: 0, size: 0, flags: 0 };
      let baseOffset = m.start; // padrão do Chromium: "default-base-is-moof"
      if (tf & 0x01) { baseOffset = Number(buf.readBigUInt64BE(q)); q += 8; }
      if (tf & 0x02) q += 4;
      let defDur = d.duration; let defSize = d.size; let defFlags = d.flags;
      if (tf & 0x08) { defDur = buf.readUInt32BE(q); q += 4; }
      if (tf & 0x10) { defSize = buf.readUInt32BE(q); q += 4; }
      if (tf & 0x20) { defFlags = buf.readUInt32BE(q); q += 4; }
      const track = get(id);
      let nextData = null;
      for (const trun of readBoxes(buf, traf.body, traf.end).filter((b) => b.type === 'trun')) {
        const vf = buf.readUInt32BE(trun.body); const version = vf >>> 24; const fl = vf & 0xffffff;
        let r = trun.body + 4;
        const count = buf.readUInt32BE(r); r += 4;
        let dataStart = nextData ?? baseOffset;
        if (fl & 0x01) { dataStart = baseOffset + buf.readInt32BE(r); r += 4; }
        let firstFlags = null;
        if (fl & 0x04) { firstFlags = buf.readUInt32BE(r); r += 4; }
        let total = 0;
        for (let i = 0; i < count; i += 1) {
          const dur = fl & 0x100 ? buf.readUInt32BE((r += 4) - 4) : defDur;
          const size = fl & 0x200 ? buf.readUInt32BE((r += 4) - 4) : defSize;
          let flags = fl & 0x400 ? buf.readUInt32BE((r += 4) - 4) : defFlags;
          if (i === 0 && firstFlags !== null) flags = firstFlags;
          const cto = fl & 0x800 ? (version ? buf.readInt32BE((r += 4) - 4) : buf.readUInt32BE((r += 4) - 4)) : 0;
          track.samples.push({ dur, size, sync: !(flags & 0x10000), cto });
          total += size;
        }
        if (count) track.chunks.push({ offset: dataStart, size: total, count });
        nextData = dataStart + total;
      }
    }
  }
  return tracks;
}

function sampleTables(t) {
  const stts = []; for (const s of t.samples) { const last = stts[stts.length - 1]; if (last && last[1] === s.dur) last[0] += 1; else stts.push([1, s.dur]); }
  const anyCto = t.samples.some((s) => s.cto !== 0);
  const ctts = []; if (anyCto) for (const s of t.samples) { const last = ctts[ctts.length - 1]; if (last && last[1] === s.cto) last[0] += 1; else ctts.push([1, s.cto]); }
  const allSync = t.samples.every((s) => s.sync);
  const stss = allSync ? [] : t.samples.map((s, i) => (s.sync ? i + 1 : 0)).filter(Boolean);
  const stsc = []; t.chunks.forEach((c, i) => { const last = stsc[stsc.length - 1]; if (!last || last[1] !== c.count) stsc.push([i + 1, c.count, 1]); });
  const parts = [
    fullBox('stts', 0, 0, u32(stts.length), ...stts.map(([n, d]) => u32(n, d))),
    ...(anyCto ? [fullBox('ctts', 1, 0, u32(ctts.length), ...ctts.map(([n, o]) => Buffer.concat([u32(n), i32(o)])))] : []),
    ...(allSync ? [] : [fullBox('stss', 0, 0, u32(stss.length), u32(...stss))]),
    fullBox('stsc', 0, 0, u32(stsc.length), ...stsc.map((e) => u32(...e))),
    fullBox('stsz', 0, 0, u32(0, t.samples.length), u32(...t.samples.map((s) => s.size))),
  ];
  return { parts, duration: t.samples.reduce((a, s) => a + s.dur, 0) };
}

function co64(offsets) {
  const b = Buffer.alloc(8 * offsets.length);
  offsets.forEach((o, i) => b.writeBigUInt64BE(BigInt(o), i * 8));
  return fullBox('co64', 0, 0, u32(offsets.length), b);
}

/** Durações em mvhd/tkhd/mdhd (versão 0 ou 1). */
function withDuration(buf, b, duration, kind) {
  const out = Buffer.from(buf.subarray(b.start, b.end));
  const v = out[b.body - b.start];
  const at = b.body - b.start + 4 + (kind === 'tkhd' ? (v ? 8 + 8 + 4 + 4 : 4 + 4 + 4 + 4) : (v ? 8 + 8 + 4 : 4 + 4 + 4));
  if (v) out.writeBigUInt64BE(BigInt(Math.round(duration)), at); else out.writeUInt32BE(Math.min(0xffffffff, Math.round(duration)) >>> 0, at);
  return out;
}

async function fixMp4(file) {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r');
  let closed = false;
  const closeIn = () => { if (!closed) { closed = true; fs.closeSync(fd); } };
  try {
    const top = scanTop(fd, size);
    const ftypB = top.find((b) => b.type === 'ftyp');
    const moovB = top.find((b) => b.type === 'moov');
    if (!ftypB || !moovB || !top.some((b) => b.type === 'moof')) return { ok: false, reason: 'não é fragmentado' };
    const buf = readAt(fd, moovB.start, moovB.end);
    const moov = { start: 0, end: buf.length, body: moovB.header };
    const kids = readBoxes(buf, moov.body, moov.end);
    const trex = new Map();
    const mvex = kids.find((b) => b.type === 'mvex');
    if (mvex) for (const t of readBoxes(buf, mvex.body, mvex.end).filter((b) => b.type === 'trex')) {
      trex.set(buf.readUInt32BE(t.body + 4), { duration: buf.readUInt32BE(t.body + 12), size: buf.readUInt32BE(t.body + 16), flags: buf.readUInt32BE(t.body + 20) });
    }
    const tracks = collect(fd, top, trex);
    if (![...tracks.values()].some((t) => t.samples.length)) return { ok: false, reason: 'sem amostras' };
    const mvhd = kids.find((b) => b.type === 'mvhd');
    const movieScale = buf.readUInt32BE(mvhd.body + 4 + (buf[mvhd.body] ? 16 : 8));

    // Ordem dos dados no novo mdat: a mesma do arquivo original (todas as faixas intercaladas).
    const order = [];
    for (const [id, t] of tracks) t.chunks.forEach((c, i) => order.push({ id, i, c }));
    order.sort((a, b) => a.c.offset - b.c.offset);

    const build = (dataStart) => {
      const newOffsets = new Map([...tracks.keys()].map((id) => [id, []]));
      let pos = dataStart;
      for (const o of order) { newOffsets.get(o.id)[o.i] = pos; pos += o.c.size; }
      let movieDur = 0;
      const traks = kids.filter((b) => b.type === 'trak').map((trak) => {
        const tkhd = child(buf, trak, 'tkhd');
        const id = buf.readUInt32BE(tkhd.body + 4 + (buf[tkhd.body] ? 16 : 8));
        const t = tracks.get(id);
        if (!t || !t.samples.length) return null;
        const mdia = child(buf, trak, 'mdia'); const mdhd = child(buf, mdia, 'mdhd');
        const mediaScale = buf.readUInt32BE(mdhd.body + 4 + (buf[mdhd.body] ? 16 : 8));
        const tables = sampleTables(t);
        const dur = (tables.duration * movieScale) / mediaScale;
        movieDur = Math.max(movieDur, dur);
        const minf = child(buf, mdia, 'minf'); const stbl = child(buf, minf, 'stbl');
        const keep = (b) => !['stts', 'ctts', 'stss', 'stsc', 'stsz', 'stz2', 'stco', 'co64'].includes(b.type);
        const newStbl = box('stbl', ...readBoxes(buf, stbl.body, stbl.end).filter(keep).map((b) => buf.subarray(b.start, b.end)), ...tables.parts, co64(newOffsets.get(id)));
        const newMinf = box('minf', ...readBoxes(buf, minf.body, minf.end).map((b) => (b.type === 'stbl' ? newStbl : buf.subarray(b.start, b.end))));
        const newMdia = box('mdia', ...readBoxes(buf, mdia.body, mdia.end).map((b) => (b.type === 'minf' ? newMinf : b.type === 'mdhd' ? withDuration(buf, b, tables.duration, 'mdhd') : buf.subarray(b.start, b.end))));
        return box('trak', ...readBoxes(buf, trak.body, trak.end).map((b) => (b.type === 'mdia' ? newMdia : b.type === 'tkhd' ? withDuration(buf, b, dur, 'tkhd') : buf.subarray(b.start, b.end))));
      }).filter(Boolean);
      const rest = kids.filter((b) => !['mvhd', 'trak', 'mvex'].includes(b.type)).map((b) => buf.subarray(b.start, b.end));
      return { moov: box('moov', withDuration(buf, mvhd, movieDur, 'mvhd'), ...traks, ...rest), total: pos - dataStart };
    };

    const ftyp = readAt(fd, ftypB.start, ftypB.end);
    const first = build(0);
    const dataStart = ftyp.length + first.moov.length + 16;
    const { moov: newMoov, total } = build(dataStart); // co64: o tamanho do moov não muda com os offsets
    const mdatHead = Buffer.alloc(16);
    mdatHead.writeUInt32BE(1, 0); mdatHead.write('mdat', 4, 'latin1'); mdatHead.writeBigUInt64BE(BigInt(16 + total), 8);

    const tmp = `${file}.fix`;
    // A cópia (a parte pesada) é assíncrona: não trava o Apex enquanto ajusta um vídeo grande.
    const out = await fs.promises.open(tmp, 'w');
    try {
      await out.write(Buffer.concat([ftyp, newMoov, mdatHead]));
      const chunk = Buffer.alloc(4 * 1024 * 1024);
      const read = (len, pos) => new Promise((res, rej) => fs.read(fd, chunk, 0, len, pos, (e, n) => (e ? rej(e) : res(n))));
      for (const o of order) {
        let left = o.c.size; let p = o.c.offset;
        while (left > 0) { const n = await read(Math.min(chunk.length, left), p); if (n <= 0) throw new Error('arquivo curto'); await out.write(chunk, 0, n); left -= n; p += n; }
      }
    } finally { await out.close(); }
    closeIn();
    fs.renameSync(tmp, file);
    return { ok: true };
  } catch (error) {
    try { closeIn(); } catch { /* já fechado */ }
    try { fs.unlinkSync(`${file}.fix`); } catch { /* nada */ }
    return { ok: false, reason: String((error && error.message) || error) };
  } finally {
    try { closeIn(); } catch { /* já fechado */ }
  }
}

/** Ajusta (uma vez) os vídeos de uma pasta que ainda estejam fragmentados — os gravados antes desta versão. */
async function fixFolder(dir, skip = new Set()) {
  let fixed = 0;
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.mp4')); } catch { return 0; }
  for (const n of names) {
    if (skip.has(require('node:path').join(dir, n))) continue;
    const r = await fixMp4(require('node:path').join(dir, n)).catch(() => ({ ok: false }));
    if (r.ok) fixed += 1;
  }
  return fixed;
}

module.exports = { fixMp4, fixFolder };

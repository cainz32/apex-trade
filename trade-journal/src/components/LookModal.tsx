import { useEffect, useState } from 'react';
import { Check, Film, ImagePlus, Link2, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { DEFAULT_LOOK, setLook, setSettings, useData, type Look, type Particle, type ThemeName } from '../lib/store';
import { ACCENTS, MONEY_PRESETS, THEMES, matchImage, shrinkImage } from '../lib/look';
import { PHOTOS, PHOTO_CATS, photoBySrc, photoSrc, photoThumb } from '../lib/photos';
import { delMedia, putMedia } from '../lib/media';
import { fmtMoney } from '../lib/stats';
import { SCENES } from './Scenes';

const TABS = ['Fundos', 'Vidro', 'Temas', 'Cores', 'Dinheiro', 'Meus visuais'] as const;
const PARTS: [Particle, string][] = [['none', 'Nenhuma'], ['snow', 'Neve'], ['stars', 'Estrelas'], ['bokeh', 'Luzes']];

/** Tema que combina com o fundo: claro pede Platinum, escuro mantém o escuro que você já usa. */
const themeFor = (tone: 'dark' | 'light', cur: ThemeName): ThemeName => (tone === 'light' ? (cur === 'light' ? 'light' : 'platinum') : cur === 'onyx' ? 'onyx' : 'midnight');

/** Aparência numa gaveta à direita: o diário fica visível atrás e muda na hora. */
export default function LookModal({ onClose }: { onClose: () => void }) {
  const d = useData(); const l = d.settings.look;
  const [tab, setTab] = useState<(typeof TABS)[number]>('Fundos');
  const [cat, setCat] = useState<string>('Todos');
  const [err, setErr] = useState('');
  const [url, setUrl] = useState('');
  const [saveName, setSaveName] = useState('');
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);

  const match = (tone: 'dark' | 'light', accent: string): Partial<Look> => (l.autoMatch ? { theme: themeFor(tone, l.theme), accent } : {});
  const pickScene = (id: string) => { const s = SCENES.find((x) => x.id === id)!; setLook({ bgKind: 'scene', scene: id, ...match(s.tone, s.accent) }); };
  const pickPhoto = (id: string) => { const p = PHOTOS.find((x) => x.id === id)!; setLook({ bgKind: 'image', bg: photoSrc(id), ...match(p.tone, p.accent) }); };
  const useImage = async (src: string) => {
    setLook({ bgKind: 'image', bg: src });
    if (l.autoMatch) { const m = await matchImage(src); if (m) setLook({ theme: themeFor(m.theme === 'midnight' ? 'dark' : 'light', l.theme), accent: m.accent }); }
  };
  const pickFile = async (f?: File) => { if (!f) return; try { await useImage(await shrinkImage(f)); setErr(''); } catch (e) { setErr((e as Error).message); } };
  const pickVideo = async (f?: File) => {
    if (!f) return;
    if (f.size > 300 * 1024 * 1024) { setErr('Vídeo grande demais (máx. 300 MB).'); return; }
    try { await putMedia('bg-video', f); setLook({ bgKind: 'video', video: `${f.name}#${Date.now()}` }); setErr(''); } catch { setErr('Não consegui guardar o vídeo.'); }
  };
  const cur = l.bgKind === 'image' ? photoBySrc(l.bg) : undefined;
  const isPhoto = (id: string) => l.bgKind === 'image' && l.bg === photoSrc(id);
  const ownImage = l.bgKind === 'image' && l.bg && !PHOTOS.some((p) => l.bg === photoSrc(p.id));
  const looks = d.settings.looks ?? [];

  return (
    <aside className="look-drawer" role="dialog" aria-label="Aparência">
      <header className="ld-head">
        <div><h2>Aparência</h2><small>Muda na hora. O painel se ajusta ao fundo.</small></div>
        <button className="icon" onClick={onClose} aria-label="Fechar"><X size={16} /></button>
      </header>
      <div className="ld-tabs">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      <div className="ld-body">
        {tab === 'Fundos' && <>
          <label className="look-row"><span><b>Painel combina com o fundo</b><small>Troca o tema e a cor de destaque sozinho</small></span><button className={`switch ${l.autoMatch ? 'on' : ''}`} onClick={() => setLook({ autoMatch: !l.autoMatch })}><i /></button></label>
          <div className="chips ld-cats">{['Todos', ...PHOTO_CATS, 'Animados'].map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</div>
          <div className="bg-grid">
            {cat === 'Todos' && <button className={`bg-card none ${!l.bgKind ? 'on' : ''}`} onClick={() => setLook({ bgKind: '' })}><span>Sem fundo</span>{!l.bgKind && <Check size={14} />}</button>}
            {PHOTOS.filter((p) => cat === 'Todos' || p.cat === cat).map((p) => (
              <button key={p.id} className={`bg-card ${isPhoto(p.id) ? 'on' : ''}`} style={{ backgroundImage: `url("${photoThumb(p.id)}")` }} onClick={() => pickPhoto(p.id)} title={p.credit ? `${p.name} · foto: ${p.credit} (${p.license})` : p.name}>
                {p.fx && <em className="bg-tag">{p.fx === '3d' ? '3D' : 'HOVER'}</em>}<span>{p.name}</span>{isPhoto(p.id) && <Check size={14} />}
              </button>))}
            {(cat === 'Todos' || cat === 'Animados') && SCENES.map((s) => (
              <button key={s.id} className={`bg-card ${l.bgKind === 'scene' && l.scene === s.id ? 'on' : ''}`} style={{ background: s.thumb }} onClick={() => pickScene(s.id)} title={s.name}>
                <em className="bg-tag">ANIMADO</em><span>{s.name}</span>{l.bgKind === 'scene' && l.scene === s.id && <Check size={14} />}
              </button>))}
          </div>
          <div className="money-box">
            <small>SEU FUNDO</small>
            <div className="row-btns">
              <label className={`ghost ${ownImage ? 'on' : ''}`}><ImagePlus size={15} /> Sua foto<input type="file" accept="image/*" hidden onChange={(e) => void pickFile(e.target.files?.[0])} /></label>
              <label className={`ghost ${l.bgKind === 'video' ? 'on' : ''}`}><Film size={15} /> Seu vídeo<input type="file" accept="video/mp4,video/webm" hidden onChange={(e) => void pickVideo(e.target.files?.[0])} /></label>
              {l.bgKind === 'video' && <button className="ghost danger" onClick={() => { void delMedia('bg-video'); setLook({ bgKind: '', video: undefined }); }}><Trash2 size={15} /> Tirar vídeo</button>}
            </div>
            <div className="ld-url"><Link2 size={14} /><input placeholder="ou cole o link de uma imagem" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && url.trim()) { void useImage(url.trim()); setUrl(''); } }} /><button className="ghost sm" disabled={!url.trim()} onClick={() => { void useImage(url.trim()); setUrl(''); }}>Usar</button></div>
            {err && <p className="neg">{err}</p>}
            <p className="muted">Foto e vídeo ficam só no seu computador. Vídeo em loop, sem som.</p>
            {cur?.credit && <p className="muted ld-credit">Fundo atual: foto de {cur.credit} ({cur.license}){cur.page && <> · <a href={cur.page} target="_blank" rel="noreferrer">ver original</a></>}</p>}
          </div>
          <div className="money-box">
            <small>EFEITOS</small>
            <div className="chips">{PARTS.map(([k, n]) => <button key={k} className={l.particles === k ? 'on' : ''} onClick={() => setLook({ particles: k })}>{n}</button>)}</div>
            <label className="look-row"><span>Movimento (nuvens, ondas, estrelas)</span><button className={`switch ${l.motion ? 'on' : ''}`} onClick={() => setLook({ motion: !l.motion })}><i /></button></label>
            <div className="look-row"><span>Cursor do mouse</span></div>
            <div className="chips">{([['normal', 'Padrão'], ['dot', 'Ponto'], ['ring', 'Anel'], ['cross', 'Mira'], ['big', 'Seta grande']] as const).map(([k, n]) => <button key={k} className={(l.cursor || 'normal') === k ? 'on' : ''} onClick={() => setLook({ cursor: k })}>{n}</button>)}</div>
            <label className="look-row"><span>Efeito 3D e rastro do mouse</span><button className={`switch ${l.parallax ? 'on' : ''}`} onClick={() => setLook({ parallax: !l.parallax })}><i /></button></label>
          </div>
        </>}
        {tab === 'Vidro' && <div className="money-box">
          <small>PAINEL DE VIDRO</small>
          <Slider label="Opacidade do painel" v={l.glass} min={0.25} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} on={(v) => setLook({ glass: v })} />
          <Slider label="Desfoque atrás do painel" v={l.blur} min={0} max={40} step={1} fmt={(v) => (v ? `${v}px` : 'sem')} on={(v) => setLook({ blur: v })} />
          <Slider label="Escurecer o fundo" v={l.bgDim} min={0} max={0.85} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} on={(v) => setLook({ bgDim: v })} />
          <div className="chips">
            <button onClick={() => setLook({ glass: 0.2, blur: 18, bgDim: 0.1 })}>Vidro claro</button>
            <button onClick={() => setLook({ glass: 0.36, blur: 10, bgDim: 0.2 })}>Equilibrado</button>
            <button onClick={() => setLook({ glass: 0.92, blur: 12, bgDim: 0.5 })}>Foco nos números</button>
          </div>
          {!l.bgKind && <p className="muted">Escolha um fundo na aba Fundos para ver o vidro.</p>}
        </div>}
        {tab === 'Temas' && <div className="th-grid">{THEMES.map((t) => (
          <button key={t.id} className={`th-card ${l.theme === t.id ? 'on' : ''}`} onClick={() => setLook({ theme: t.id })}>
            <div className="th-prev" style={{ background: t.swatch[0] }}><i style={{ background: t.swatch[1] }} /><i style={{ background: t.swatch[1] }} /><em style={{ background: t.swatch[2] }} /></div>
            <b>{t.name}</b><small>{t.sub}</small>
          </button>))}</div>}
        {tab === 'Cores' && <>
          <div className="sw-grid">{ACCENTS.map((c) => <button key={c} className={l.accent === c ? 'on' : ''} style={{ background: c }} onClick={() => setLook({ accent: c })} aria-label={c} />)}</div>
          <label className="look-row"><span>Outra cor</span><input type="color" value={l.accent} onChange={(e) => setLook({ accent: e.target.value })} /></label>
          <p className="muted">A cor de destaque aparece nos botões, abas e gráficos.</p>
        </>}
        {tab === 'Dinheiro' && <>
          <div className="money-box">
            <small>CORES DO DINHEIRO</small>
            <b className="money-big" style={{ color: l.win }}>{fmtMoney(4320, d.settings.currency, true)}</b>
            {([['win', 'Ganho', 'Dia ou trade com lucro', 605], ['loss', 'Perda', 'Dia ou trade com prejuízo', -379], ['be', 'Empate', 'Dentro da faixa de empate', 0]] as const).map(([k, name, sub, v]) => (
              <label key={k} className="money-row"><input type="color" value={l[k]} onChange={(e) => setLook({ [k]: e.target.value })} /><span><b>{name}</b><small>{sub} · {l[k]}</small></span><b style={{ color: l[k] }}>{fmtMoney(v, d.settings.currency, true)}</b></label>))}
            <div className="chips">{MONEY_PRESETS.map((p) => <button key={p.name} className={l.win === p.win && l.loss === p.loss ? 'on' : ''} onClick={() => setLook({ win: p.win, loss: p.loss, be: p.be })}><i className="dot" style={{ background: p.win }} /><i className="dot" style={{ background: p.loss }} />{p.name}</button>)}</div>
          </div>
          <div className="money-box">
            <small>MOEDA</small>
            <div className="chips">{['USD', 'EUR', 'GBP', 'BRL', 'CHF', 'AUD', 'CAD', 'JPY'].map((c) => <button key={c} className={d.settings.currency === c ? 'on' : ''} onClick={() => setSettings({ currency: c })}>{c}</button>)}</div>
            <p className="muted">Só troca o símbolo mostrado. Os valores não são convertidos.</p>
          </div>
          <div className="money-box">
            <small>FAIXA DE EMPATE</small>
            <label className="look-row"><span>Trades entre −X e +X contam como empate</span><input className="num" value={l.beBand || ''} placeholder="0" onChange={(e) => setLook({ beBand: Number(e.target.value.replace(',', '.')) || 0 })} /></label>
          </div>
        </>}
        {tab === 'Meus visuais' && <>
          <div className="money-box">
            <small>SALVAR ESTE VISUAL</small>
            <div className="ld-url"><input placeholder="Nome (ex.: Dia de NY, Foco)" value={saveName} onChange={(e) => setSaveName(e.target.value)} /><button className="primary sm" disabled={!saveName.trim()} onClick={() => { setSettings({ looks: [...looks, { id: crypto.randomUUID(), name: saveName.trim(), look: { ...l } }] }); setSaveName(''); }}><Save size={13} /> Salvar</button></div>
            <p className="muted">Guarda fundo, vidro, tema e cores juntos. Vídeo de fundo não vai junto.</p>
          </div>
          {looks.length === 0 && <p className="muted">Nenhum visual salvo ainda.</p>}
          <div className="bg-grid">{looks.map((s) => (
            <div key={s.id} className="bg-card saved" style={s.look.bgKind === 'image' && s.look.bg ? { backgroundImage: `url("${s.look.bg}")` } : s.look.bgKind === 'scene' ? { background: SCENES.find((x) => x.id === s.look.scene)?.thumb } : { background: THEMES.find((t) => t.id === s.look.theme)?.swatch[0] }}>
              <button className="bg-hit" onClick={() => setLook({ ...s.look, video: s.look.bgKind === 'video' ? l.video : s.look.video })}><span>{s.name}</span></button>
              <button className="icon bg-del" aria-label="Apagar" onClick={() => setSettings({ looks: looks.filter((x) => x.id !== s.id) })}><Trash2 size={12} /></button>
            </div>))}</div>
        </>}
      </div>
      <footer className="look-foot"><span className="muted">{THEMES.find((t) => t.id === l.theme)?.name}</span><span className="sp" /><button className="ghost sm" onClick={() => setLook({ ...DEFAULT_LOOK, beBand: l.beBand })}><RotateCcw size={13} /> Restaurar padrão</button></footer>
    </aside>
  );
}

function Slider({ label, v, min, max, step, fmt, on }: { label: string; v: number; min: number; max: number; step: number; fmt: (v: number) => string; on: (v: number) => void }) {
  return <label className="ld-slider"><span>{label}<b>{fmt(v)}</b></span><input type="range" min={min} max={max} step={step} value={v} onChange={(e) => on(Number(e.target.value))} /></label>;
}

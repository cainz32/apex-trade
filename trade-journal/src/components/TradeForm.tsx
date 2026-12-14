import { sessionOf, tradingDay } from '../lib/stats';
import { useMemo, useState } from 'react';
import { ImagePlus, Star, Trash2 } from 'lucide-react';
import { ASSETS, EMOTIONS, MISTAKES, marketOf } from '../lib/catalog';
import { remove, uid, upsert, useData, type Trade } from '../lib/store';
import { fmtMoney, rOf, fmtR } from '../lib/stats';
import { Chips, Field, Modal } from './ui';
import TradeChart from './TradeChart';

const toLocal = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); if (isNaN(+d)) return ''; const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
/** Data digitada → ISO. Enquanto a data está incompleta (o campo fica vazio), não muda nada. */
const fromLocal = (v: string) => { if (!v) return ''; const d = new Date(v); return isNaN(+d) ? '' : d.toISOString(); };
const n = (v: string) => { const x = Number(v.replace(',', '.')); return v.trim() === '' || !isFinite(x) ? undefined : x; };

/** Nova operação / editar: todos os ativos do catálogo, cálculo automático para futuros, erros, emoção, notas e prints. */
export default function TradeForm({ trade, onClose }: { trade?: Trade; onClose: () => void }) {
  const d = useData();
  const [t, setT] = useState<Trade>(() => trade ?? { id: uid(), accountId: d.accounts.find((a) => a.status === 'Ativa')?.id ?? '', symbol: '', side: 'Compra', open: new Date().toISOString(), qty: 1, pnl: 0, fees: 0, mistakes: [], tags: [], images: [], source: 'manual', planFollowed: true });
  const [txt, setTxt] = useState<Record<string, string>>(() => ({ entry: trade?.entry?.toString() ?? '', exit: trade?.exit?.toString() ?? '', sl: trade?.sl?.toString() ?? '', tp: trade?.tp?.toString() ?? '', pnl: trade ? String(trade.pnl) : '', fees: trade ? String(trade.fees) : '', risk: trade?.risk?.toString() ?? '', qty: String(trade?.qty ?? 1), tags: trade?.tags.join(', ') ?? '' }));
  const set = (patch: Partial<Trade>) => setT((c) => ({ ...c, ...patch }));
  const assets = useMemo(() => [...d.customAssets, ...ASSETS], [d.customAssets]);
  const asset = assets.find((a) => a.symbol === t.symbol.toUpperCase());
  // Futuros: resultado e risco saem do preço x valor do ponto
  const auto = (() => {
    const e = n(txt.entry), x = n(txt.exit), s = n(txt.sl), q = n(txt.qty) ?? 1;
    if (!asset?.pointValue || e === undefined) return null;
    const dir = t.side === 'Compra' ? 1 : -1;
    return { pnl: x !== undefined ? (x - e) * dir * asset.pointValue * q : undefined, risk: s !== undefined ? Math.abs(e - s) * asset.pointValue * q : undefined };
  })();
  const final = (): Trade => ({ ...t, symbol: t.symbol.toUpperCase().trim(), qty: n(txt.qty) ?? 1, entry: n(txt.entry), exit: n(txt.exit), sl: n(txt.sl), tp: n(txt.tp),
    pnl: n(txt.pnl) ?? auto?.pnl ?? 0, fees: n(txt.fees) ?? 0, risk: n(txt.risk) ?? auto?.risk, tags: txt.tags.split(',').map((s) => s.trim()).filter(Boolean) });
  const preview = final();
  const addImage = (file: File) => {
    const r = new FileReader();
    r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1600 / img.width); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); set({ images: [...t.images, c.toDataURL('image/jpeg', 0.82)] }); }; img.src = String(r.result); };
    r.readAsDataURL(file);
  };
  const save = () => { if (!preview.symbol || isNaN(Date.parse(preview.open))) return; upsert('trades', preview); onClose(); };
  return (
    <Modal title={trade ? 'Editar operação' : 'Nova operação'} onClose={onClose} wide
      footer={<>{trade && <button className="ghost danger" onClick={() => { if (confirm('Apagar esta operação?')) { remove('trades', t.id); onClose(); } }}><Trash2 size={15} /> Apagar</button>}<button type="button" className={`ghost ${t.starred ? 'on-star' : ''}`} onClick={() => set({ starred: !t.starred })} title="Seus melhores trades ficam na Vitrine"><Star size={15} /> {t.starred ? 'Na Vitrine' : 'Fixar na Vitrine'}</button><span className="sp" />
        <span className="muted">Resultado: <b className={preview.pnl - preview.fees >= 0 ? 'pos' : 'neg'}>{fmtMoney(preview.pnl - preview.fees, d.settings.currency, true)}</b> · {fmtR(rOf(preview))}</span>
        <button className="ghost" onClick={onClose}>Cancelar</button><button className="primary" onClick={save} disabled={!preview.symbol}>Salvar</button></>}>
      {trade && <TradeChart trade={trade} />}
      <div className="form-grid" onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) addImage(f); }}>
        <Field label="Conta" span={2}><select value={t.accountId} onChange={(e) => set({ accountId: e.target.value })}><option value="">Sem conta</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Ativo" span={2} hint={asset ? `${asset.name} · ${asset.market}${asset.pointValue ? ` · US$ ${asset.pointValue}/ponto` : ''}` : t.symbol ? `${marketOf(t.symbol, d.customAssets)} (adicione em Configurações › Ativos)` : 'Digite ou escolha: EURUSD, XAUUSD, NQ, ES…'}>
          <input list="tj-assets" value={t.symbol} onChange={(e) => set({ symbol: e.target.value.toUpperCase() })} placeholder="Ex.: XAUUSD" autoFocus={!trade && !window.matchMedia("(pointer: coarse)").matches} />
          <datalist id="tj-assets">{assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.name} · {a.market}</option>)}</datalist>
        </Field>
        <Field label="Lado" span={2}><div className="seg">{(['Compra', 'Venda'] as const).map((s) => <button key={s} type="button" className={t.side === s ? `on ${s === 'Compra' ? 'buy' : 'sell'}` : ''} onClick={() => set({ side: s })}>{s}</button>)}</div></Field>
        <Field label="Entrada (data e hora)" span={3}><input type="datetime-local" value={toLocal(t.open)} onChange={(e) => { const v = fromLocal(e.target.value); if (v) set({ open: v }); }} /></Field>
        <Field label="Saída (data e hora)" span={3}><input type="datetime-local" value={toLocal(t.close)} onChange={(e) => set({ close: fromLocal(e.target.value) || undefined })} /></Field>
        <Field label="Sessão" span={6} hint={`${t.session ? 'Escolhida por você' : `Pelo horário: ${sessionOf(t.open)}`} · conta no dia ${tradingDay(t.open).split('-').reverse().join('/')} (o dia vira às 18h de Nova York)`}>
          <div className="seg ses-seg">{([['', 'Auto'], ['Ásia', 'Ásia'], ['Londres', 'Londres'], ['Nova York', 'NY']] as const).map(([k, n]) => <button key={k || 'auto'} type="button" className={(t.session ?? '') === k ? 'on' : ''} onClick={() => set({ session: (k || undefined) as Trade['session'] })}>{n}</button>)}</div>
        </Field>
        <Field label={asset?.market === 'Futuros' || asset?.market === 'Agrícolas' ? 'Contratos' : 'Lote'}><input value={txt.qty} onChange={(e) => setTxt({ ...txt, qty: e.target.value })} /></Field>
        <Field label="Preço de entrada"><input value={txt.entry} onChange={(e) => setTxt({ ...txt, entry: e.target.value })} /></Field>
        <Field label="Preço de saída"><input value={txt.exit} onChange={(e) => setTxt({ ...txt, exit: e.target.value })} /></Field>
        <Field label="Stop"><input value={txt.sl} onChange={(e) => setTxt({ ...txt, sl: e.target.value })} /></Field>
        <Field label="Alvo"><input value={txt.tp} onChange={(e) => setTxt({ ...txt, tp: e.target.value })} /></Field>
        <Field label="Resultado (US$)" hint={auto?.pnl !== undefined && txt.pnl === '' ? `Calculado: ${fmtMoney(auto.pnl, 'USD', true)}` : 'Lucro ou perda bruta'}><input value={txt.pnl} placeholder={auto?.pnl !== undefined ? auto.pnl.toFixed(2) : '0'} onChange={(e) => setTxt({ ...txt, pnl: e.target.value })} /></Field>
        <Field label="Taxas/comissão"><input value={txt.fees} onChange={(e) => setTxt({ ...txt, fees: e.target.value })} placeholder="0" /></Field>
        <Field label="Risco (US$)" hint={auto?.risk !== undefined && txt.risk === '' ? `Calculado: ${fmtMoney(auto.risk)}` : 'Quanto perderia no stop (para o R)'}><input value={txt.risk} placeholder={auto?.risk !== undefined ? auto.risk.toFixed(2) : ''} onChange={(e) => setTxt({ ...txt, risk: e.target.value })} /></Field>
        <Field label="Setup" span={2}><select value={t.setup ?? ''} onChange={(e) => set({ setup: e.target.value || undefined })}><option value="">—</option>{d.setups.map((s) => <option key={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Seguiu o plano?" span={2}><div className="seg">{[true, false].map((v) => <button key={String(v)} type="button" className={t.planFollowed === v ? (v ? 'on buy' : 'on sell') : ''} onClick={() => set({ planFollowed: v })}>{v ? 'Sim' : 'Não'}</button>)}</div></Field>
        <Field label="Nota do trade" span={2}><div className="stars">{[1, 2, 3, 4, 5].map((s) => <button key={s} type="button" className={(t.rating ?? 0) >= s ? 'on' : ''} onClick={() => set({ rating: t.rating === s ? undefined : s })}>★</button>)}</div></Field>
        <Field label="Erros" span={6}><Chips multi options={MISTAKES} value={t.mistakes} onChange={(v) => set({ mistakes: v })} /></Field>
        <Field label="Emoção" span={6}><Chips options={EMOTIONS} value={t.emotion ? [t.emotion] : []} onChange={(v) => set({ emotion: v[0] })} /></Field>
        <Field label="Tags (separe por vírgula)" span={6}><input value={txt.tags} onChange={(e) => setTxt({ ...txt, tags: e.target.value })} placeholder="ex.: notícia, tendência, A+" /></Field>
        <Field label="Notas" span={6}><textarea rows={4} value={t.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} placeholder="Por que entrou, o que viu, o que faria diferente…" /></Field>
        <div className="images" style={{ gridColumn: 'span 6' }}>
          {t.images.map((src, i) => <div key={i} className="img"><img src={src} alt={`Print ${i + 1}`} /><button className="icon" onClick={() => set({ images: t.images.filter((_, k) => k !== i) })} aria-label="Tirar print"><Trash2 size={14} /></button></div>)}
          <label className="img add"><ImagePlus size={20} /><span>Adicionar print<small>ou cole com Ctrl+V</small></span><input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) addImage(f); }} /></label>
        </div>
      </div>
    </Modal>
  );
}

import { useState } from 'react';
import { FolderOpen, Plus, Trash2 } from 'lucide-react';
import { MARKETS, type Market } from '../lib/catalog';
import { emptyData, getData, update, useData, type Data } from '../lib/store';
import { Card, Field } from '../components/ui';
import CloudCard from '../components/CloudCard';
import { LANGS, deviceLang } from '../components/Splash';

export default function SettingsPage() {
  const d = useData();
  const [asset, setAsset] = useState({ symbol: '', name: '', market: 'Forex' as Market, pointValue: '' });
  const set = (p: Partial<Data['settings']>) => update((x) => ({ ...x, settings: { ...x.settings, ...p } }));
  const backup = () => { const t = JSON.stringify(getData()); const name = `trade-journal-${new Date().toISOString().slice(0, 10)}.json`; if (window.tj) void window.tj.saveFile(name, t); else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t])); a.download = name; a.click(); } };
  const restore = async () => { const f = window.tj ? await window.tj.openFile([{ name: 'Backup', extensions: ['json'] }]) : null; if (!f) return; try { const data = JSON.parse(f.text) as Data; if (data.version !== 1) throw new Error(); if (confirm('Substituir os dados atuais pelo backup?')) update(() => ({ ...emptyData(), ...data })); } catch { alert('Arquivo de backup inválido.'); } };
  return (
    <div className="page narrow">
      <CloudCard />
      <Card title="Geral">
        <div className="form-grid">
          <Field label="Idioma da saudação" span={2}><select value={d.settings.lang || deviceLang()} onChange={(e) => set({ lang: e.target.value })}>{LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></Field>
          <Field label="Seu nome" span={2}><input value={d.settings.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Moeda dos resultados" span={2}><select value={d.settings.currency} onChange={(e) => set({ currency: e.target.value })}>{['USD', 'EUR', 'GBP', 'BRL', 'CHF', 'AUD', 'CAD', 'JPY'].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Meta do mês" span={2}><input value={d.settings.monthGoal || ''} onChange={(e) => set({ monthGoal: Number(e.target.value) || 0 })} /></Field>
          <Field label="Máximo de trades por dia" span={2} hint="Usado nas análises de excesso de trades"><input value={d.settings.maxTradesDay || ''} onChange={(e) => set({ maxTradesDay: Number(e.target.value) || 0 })} /></Field>
          <Field label="Perda máxima do dia" span={2} hint="Usada nas Proteções e no Coach"><input value={d.settings.maxLossDay || ''} onChange={(e) => set({ maxLossDay: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
          <Field label="Buscar operações do Apex sozinho" span={2}><button className={`switch ${d.settings.apexSync ? 'on' : ''}`} onClick={() => set({ apexSync: !d.settings.apexSync })}><i /></button></Field>
        </div>
      </Card>
      <Card title="Seus ativos" extra={<span className="muted">{d.customAssets.length} seus + catálogo com mais de 150</span>}>
        <div className="form-grid">
          <Field label="Símbolo"><input value={asset.symbol} onChange={(e) => setAsset({ ...asset, symbol: e.target.value.toUpperCase() })} placeholder="Ex.: US30.cash" /></Field>
          <Field label="Nome" span={2}><input value={asset.name} onChange={(e) => setAsset({ ...asset, name: e.target.value })} /></Field>
          <Field label="Mercado"><select value={asset.market} onChange={(e) => setAsset({ ...asset, market: e.target.value as Market })}>{MARKETS.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="US$ por ponto" hint="Só futuros"><input value={asset.pointValue} onChange={(e) => setAsset({ ...asset, pointValue: e.target.value })} /></Field>
          <Field label=" "><button className="primary" disabled={!asset.symbol} onClick={() => { update((x) => ({ ...x, customAssets: [...x.customAssets.filter((a) => a.symbol !== asset.symbol), { symbol: asset.symbol, name: asset.name || asset.symbol, market: asset.market, pointValue: Number(asset.pointValue) || undefined }] })); setAsset({ symbol: '', name: '', market: asset.market, pointValue: '' }); }}><Plus size={15} /> Adicionar</button></Field>
        </div>
        <div className="chips">{d.customAssets.map((a) => <span key={a.symbol} className="chip-x">{a.symbol} · {a.market}<button onClick={() => update((x) => ({ ...x, customAssets: x.customAssets.filter((y) => y.symbol !== a.symbol) }))} aria-label="Tirar"><Trash2 size={12} /></button></span>)}</div>
      </Card>
      <Card title="Seus dados">
        <p className="muted">{window.tj?.web === 'browser' ? 'Seus dados ficam neste navegador (e na sua conta, se você entrou). Exporte um backup de vez em quando.' : 'Tudo fica neste PC, no arquivo do diário, com uma cópia de segurança por dia (últimos 30 dias). Se você entrar na conta, uma cópia fica na nuvem.'}</p>
        <div className="row-btns"><button className="ghost" onClick={backup}>Exportar backup</button><button className="ghost" onClick={() => void restore()}>Restaurar backup</button>{window.tj?.openDataFolder && <button className="ghost" onClick={() => void window.tj!.openDataFolder!()}><FolderOpen size={15} /> Abrir pasta dos dados</button>}</div>
      </Card>
    </div>
  );
}

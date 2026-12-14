import { useState } from 'react';
import type { Trade } from '../lib/store';
import { useData } from '../lib/store';
import { WEEKDAYS, breakdown, fmtMoney, fmtPct, fmtR, hourOf, monthKey, net, sessionOf, summarize, weekdayOf } from '../lib/stats';
import { marketOf } from '../lib/catalog';
import { Bars, Columns } from '../components/charts';
import { Card } from '../components/ui';

const TABS = ['Ativos', 'Mercados', 'Setups', 'Sessões', 'Horários', 'Dias da semana', 'Erros', 'Emoções', 'Contas', 'Lado', 'Duração', 'Tags'] as const;

export default function Reports({ trades }: { trades: Trade[] }) {
  const d = useData(); const cur = d.settings.currency;
  const [tab, setTab] = useState<(typeof TABS)[number]>('Ativos');
  const key = (t: Trade): string | string[] => {
    switch (tab) {
      case 'Ativos': return t.symbol;
      case 'Mercados': return marketOf(t.symbol, d.customAssets);
      case 'Setups': return t.setup ?? 'Sem setup';
      case 'Sessões': return sessionOf(t.open);
      case 'Horários': return `${String(hourOf(t.open)).padStart(2, '0')}h`;
      case 'Dias da semana': return WEEKDAYS[weekdayOf(t.open)];
      case 'Erros': return t.mistakes.length ? t.mistakes : 'Sem erro';
      case 'Emoções': return t.emotion ?? 'Não marcada';
      case 'Contas': return d.accounts.find((a) => a.id === t.accountId)?.name ?? 'Sem conta';
      case 'Lado': return t.side;
      case 'Tags': return t.tags.length ? t.tags : 'Sem tag';
      case 'Duração': { if (!t.close) return 'Sem saída'; const m = (Date.parse(t.close) - Date.parse(t.open)) / 60000; return m < 5 ? '< 5 min' : m < 30 ? '5–30 min' : m < 120 ? '30 min–2 h' : m < 1440 ? '2–24 h' : '> 1 dia'; }
    }
  };
  let rows = breakdown(trades, key);
  if (tab === 'Horários') rows = rows.sort((a, b) => a.key.localeCompare(b.key));
  if (tab === 'Dias da semana') rows = rows.sort((a, b) => WEEKDAYS.indexOf(a.key) - WEEKDAYS.indexOf(b.key));
  const months = breakdown(trades, (t) => monthKey(t.open)).sort((a, b) => a.key.localeCompare(b.key)).map((r) => ({ key: `${r.key.slice(5)}/${r.key.slice(2, 4)}`, net: r.net }));
  const s = summarize(trades);
  return (
    <>
      <div className="tabs">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      <div className="grid g-2">
        <Card title={`Resultado por ${tab.toLowerCase()}`}><Bars rows={rows.slice(0, 16).map((r) => ({ ...r, sub: `${r.count} trades` }))} cur={cur} /></Card>
        <Card title="Detalhe">
          <table className="tbl"><thead><tr><th>{tab}</th><th>Trades</th><th>Acerto</th><th>R médio</th><th>Resultado</th><th>% do total</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.key}><td><b>{r.key}</b></td><td>{r.count}</td><td>{fmtPct(r.winRate)}</td><td>{fmtR(r.avgR)}</td><td className={r.net >= 0 ? 'pos' : 'neg'}><b>{fmtMoney(r.net, cur, true)}</b></td><td className="muted">{s.net ? fmtPct(r.net / Math.abs(s.net)) : '—'}</td></tr>)}</tbody></table>
        </Card>
      </div>
      <div className="grid g-2">
        <Card title="Resultado por mês"><Columns rows={months} cur={cur} height={200} /></Card>
        <Card title="Por estratégia"><Bars rows={breakdown(trades, (t) => t.setup ?? 'Sem estratégia').map((r) => ({ ...r, sub: `${r.count} trades · ${fmtPct(r.winRate)}` }))} cur={cur} /></Card>
      </div>
      <Card title="Estatísticas completas">
        <div className="statgrid">
          {[['Trades', s.count], ['Ganhos / perdas', `${s.wins} / ${s.losses}`], ['Taxa de acerto', fmtPct(s.winRate)], ['Fator de lucro', s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2)], ['Expectativa por trade', fmtMoney(s.expectancy, cur, true)], ['R médio', fmtR(s.avgR)],
            ['Ganho médio', fmtMoney(s.avgWin, cur)], ['Perda média', fmtMoney(s.avgLoss, cur)], ['Melhor trade', fmtMoney(s.best, cur, true)], ['Pior trade', fmtMoney(s.worst, cur)], ['Maior queda', fmtMoney(-s.maxDD, cur)], ['Maior sequência de ganhos', s.maxWinStreak],
            ['Maior sequência de perdas', s.maxLossStreak], ['Dias operados', s.days], ['Dias verdes', `${s.greenDays} (${s.days ? fmtPct(s.greenDays / s.days) : '—'})`], ['Média por dia', fmtMoney(s.avgPerDay, cur, true)], ['Resultado bruto', fmtMoney(s.gross, cur, true)], ['Taxas', fmtMoney(s.fees, cur)],
            ['Trades com erro', trades.filter((t) => t.mistakes.length).length], ['Seguiu o plano', fmtPct(trades.filter((t) => t.planFollowed).length / Math.max(1, trades.length))], ['Resultado líquido', fmtMoney(s.net, cur, true)], ['Lucro com erros', fmtMoney(trades.filter((t) => t.mistakes.length).reduce((a, t) => a + net(t), 0), cur, true)]]
            .map(([k, v]) => <div key={String(k)}><small>{k}</small><b>{v}</b></div>)}
        </div>
      </Card>
    </>
  );
}

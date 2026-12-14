/** Importação: do Apex (sozinho, pelas contas abertas no Apex) e de planilhas CSV (MT5, cTrader, Tradovate, outras). */
import { CHART_BROKER, getData, uid, update, type Account, type Trade } from './store';

const APEX = 'http://127.0.0.1:8765';

interface ApexTrade { position: number; symbol: string; type: 'BUY' | 'SELL'; volume: number; open_time: number; open_price: number; close_time: number; close_price: number; net: number; profit: number; commission: number; swap: number; fee: number; closed: boolean; sl_initial?: number | null; tp_initial?: number | null; risk_money?: number | null }

/** Nome do ativo sem o sufixo da corretora: XAUUSD.sml -> XAUUSD, EURUSDm -> EURUSD, US30.cash -> US30. */
const base = (s: string) => { const up = s.toUpperCase().replace(/\.[A-Z0-9]+$/i, '').replace(/[^A-Z0-9]/g, ''); const m = up.match(/^([A-Z]{6})(M|X|R|PRO|RAW|ECN|STD)$/); return m ? m[1] : up; };

/** Puxa o histórico de todas as contas abertas no Apex. Cria a conta no diário se ainda não existir. */
export async function syncApex(days = 120): Promise<{ added: number; accounts: number; error?: string }> {
  let terms: { id: string; name: string; port?: number | null; active?: boolean; connector?: boolean }[] = [];
  try {
    const r = await fetch(`${APEX}/api/terminals`, { signal: AbortSignal.timeout(4000) });
    terms = ((await r.json()) as { terminals?: typeof terms }).terminals ?? [];
  } catch { return { added: 0, accounts: 0, error: 'O Apex não está aberto neste PC.' }; }
  const apis = [APEX, ...terms.filter((t) => !t.active && t.port && t.connector).map((t) => `http://127.0.0.1:${t.port}`)];
  let added = 0; let accounts = 0;
  for (const api of [...new Set(apis)]) {
    try {
      const st = await (await fetch(`${api}/api/mt5/status`, { signal: AbortSignal.timeout(4000) })).json() as { connected?: boolean; company?: string; masked_login?: string; server?: string };
      if (!st.connected) continue;
      const ext = `${st.company ?? 'MT5'} ${st.masked_login ?? ''}`.trim();
      const known = getData().accounts.some((a) => a.externalId === ext);
      if (getData().hiddenApex.includes(ext)) continue;
      // Conta de corretora de gráfico (Alpha/ACG, OANDA) que ainda não está no diário: esconde. Dá para trazer de volta em Contas.
      if (!known && CHART_BROKER.test(ext)) { update((d) => ({ ...d, hiddenApex: [...new Set([...d.hiddenApex, ext])] })); continue; }
      const h = await (await fetch(`${api}/api/mt5/history?days=${days}`, { signal: AbortSignal.timeout(15000) })).json() as { trades?: ApexTrade[] };
      const list = (h.trades ?? []).filter((t) => t.closed);
      if (!list.length) continue;
      accounts++;
      update((d) => {
        let acc = d.accounts.find((a) => a.externalId === ext);
        const accountsNext = [...d.accounts];
        if (!acc) {
          const firm = d.firms.find((f) => (st.company ?? '').toLowerCase().includes(f.name.toLowerCase().split(' ')[0]));
          acc = { id: uid(), name: ext, firmId: firm?.id ?? '', platform: 'MT5', phase: 'Demo', status: 'Ativa', size: 0, startBalance: 0, currency: 'USD', cost: 0, dailyLoss: 0, maxLoss: 0, target: 0, profitSplit: 0, startDate: new Date().toISOString().slice(0, 10), externalId: ext };
          accountsNext.push(acc);
        }
        const have = new Set(d.trades.filter((t) => t.extId).map((t) => t.extId));
        const fresh: Trade[] = [];
        for (const t of list) {
          const extId = `apex:${ext}:${t.position}`;
          if (have.has(extId)) continue;
          fresh.push({ id: uid(), accountId: acc.id, symbol: base(t.symbol), rawSymbol: t.symbol, side: t.type === 'BUY' ? 'Compra' : 'Venda',
            open: new Date(t.open_time * 1000).toISOString(), close: new Date(t.close_time * 1000).toISOString(), qty: t.volume,
            entry: t.open_price, exit: t.close_price, sl: t.sl_initial ?? undefined, tp: t.tp_initial ?? undefined,
            pnl: t.profit, fees: -((t.commission || 0) + (t.swap || 0) + (t.fee || 0)), risk: t.risk_money ?? undefined,
            mistakes: [], tags: [], images: [], source: 'apex', extId });
        }
        added += fresh.length;
        return { ...d, accounts: accountsNext, trades: [...d.trades, ...fresh] };
      });
    } catch { /* conta ocupada: tenta na próxima */ }
  }
  return { added, accounts };
}

/** CSV: descobre as colunas pelos nomes (português ou inglês) e transforma em operações. */
export function parseCsv(text: string): string[][] {
  const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : text.includes('\t') && !text.includes(',') ? '\t' : ',';
  const rows: string[][] = []; let cur = ''; let row: string[] = []; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"') q = true; else if (c === sep) { row.push(cur.trim()); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); if (row.some((x) => x)) rows.push(row); row = []; cur = ''; } else cur += c;
  }
  row.push(cur.trim()); if (row.some((x) => x)) rows.push(row);
  return rows;
}

const num = (v: string | undefined) => { if (!v) return NaN; const s = v.replace(/[^\d,.\-]/g, ''); const n = s.includes(',') && s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); return Number(n); };
const date = (v: string | undefined) => { if (!v) return ''; const m = v.match(/(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})[ T]?(\d{1,2})?:?(\d{2})?:?(\d{2})?/); if (!m) { const d = new Date(v); return isNaN(+d) ? '' : d.toISOString(); } let [y, mo, da] = [m[1], m[2], m[3]]; if (y.length !== 4) [y, mo, da] = [m[3], m[2], m[1]]; const d = new Date(Number(y), Number(mo) - 1, Number(da), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)); return isNaN(+d) ? '' : d.toISOString(); };

const FIELDS: Record<string, RegExp> = {
  symbol: /^(symbol|s[ií]mbolo|ativo|instrument|contract|contrato|product|market)$/i,
  side: /^(type|tipo|side|lado|direction|dire[cç][aã]o|buy\/sell|b\/s)/i,
  open: /^(open ?time|time|abertura|entry ?time|data|date|bought ?timestamp|opening ?time|created|hor[aá]rio|hora)/i,
  close: /^(close ?time|fechamento|exit ?time|sold ?timestamp|closing ?time)/i,
  qty: /^(volume|lots?|lote|qty|quantity|quantidade|size|contratos)/i,
  entry: /^(price|pre[cç]o|open ?price|entry ?price|buy ?price|pre[cç]o de abertura|entry)/i,
  exit: /^(close ?price|exit ?price|sell ?price|pre[cç]o de fechamento|exit)/i,
  sl: /^(s ?\/ ?l|stop ?loss|sl)$/i, tp: /^(t ?\/ ?p|take ?profit|tp)$/i,
  pnl: /^(profit|lucro|p ?& ?l|pnl|net ?profit|gross|resultado|realized)/i,
  fees: /^(commission|comiss[aã]o|fees?|taxas?|swap)/i,
};

export function mapColumns(header: string[]) {
  const m: Partial<Record<keyof typeof FIELDS, number>> = {};
  header.forEach((h, i) => {
    const name = h.trim();
    // Relatório do MT5: "Horário" e "Preço" aparecem duas vezes (a 2ª é a saída)
    if (m.open !== undefined && m.close === undefined && FIELDS.open.test(name)) { m.close = i; return; }
    if (m.entry !== undefined && m.exit === undefined && FIELDS.entry.test(name)) { m.exit = i; return; }
    for (const [k, re] of Object.entries(FIELDS)) if (m[k as keyof typeof FIELDS] === undefined && re.test(name)) { m[k as keyof typeof FIELDS] = i; break; }
  });
  return m;
}

/** Tabelas de um relatório HTML do MT5 (ou de outra plataforma) viram linhas, como num CSV. */
export function parseHtml(text: string): string[][] {
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const rows: string[][] = [];
  doc.querySelectorAll('tr').forEach((tr) => {
    const cells: string[] = [];
    tr.querySelectorAll('th,td').forEach((td) => { const span = Number(td.getAttribute('colspan') || 1); cells.push((td.textContent ?? '').replace(/\s+/g, ' ').trim()); for (let k = 1; k < span; k++) cells.push(''); });
    rows.push(cells);
  });
  return rows;
}

/** Planilha XML do Excel (como o MT5 salva "Relatório › XML") vira linhas. */
export function parseXml(text: string): string[][] {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const rows: string[][] = [];
  for (const row of Array.from(doc.getElementsByTagName('*')).filter((e) => e.localName === 'Row')) {
    const cells: string[] = [];
    for (const cell of Array.from(row.children).filter((e) => e.localName === 'Cell')) {
      const idx = Number(cell.getAttribute('ss:Index') ?? cell.getAttributeNS('urn:schemas-microsoft-com:office:spreadsheet', 'Index') ?? 0);
      while (idx && cells.length < idx - 1) cells.push('');
      cells.push((cell.textContent ?? '').trim());
      const span = Number(cell.getAttribute('ss:MergeAcross') ?? 0); for (let k = 0; k < span; k++) cells.push('');
    }
    rows.push(cells);
  }
  return rows;
}

/** Qualquer arquivo: XML, HTML ou CSV. */
export function parseAny(name: string, text: string): string[][] {
  const head = text.slice(0, 600).toLowerCase();
  if (/\.xml$/i.test(name) || head.includes('<?xml') || head.includes('<workbook')) return parseXml(text);
  if (/\.html?$/i.test(name) || head.includes('<html') || head.includes('<table')) return parseHtml(text);
  return parseCsv(text);
}

export function csvToTrades(rows: string[][], accountId: string): Trade[] {
  if (rows.length < 2) return [];
  const hi = rows.findIndex((r) => { const m = mapColumns(r); return m.symbol !== undefined && m.pnl !== undefined; });
  if (hi < 0) return [];
  const m = mapColumns(rows[hi]);
  const out: Trade[] = [];
  for (const r of rows.slice(hi + 1)) {
    // fim da tabela de posições (no relatório do MT5 vêm depois "Ordens", "Negócios", "Resultados")
    if (r.filter((c) => c).length <= 2 && out.length) break;
    const sym = r[m.symbol!]; const p = num(r[m.pnl!]);
    if (!sym || !isFinite(p) || !/[a-z]/i.test(sym)) continue;
    const sideTxt = (m.side !== undefined ? r[m.side] : '').toLowerCase();
    if (sideTxt && !/buy|sell|compra|venda|long|short|^b$|^s$/.test(sideTxt)) continue; // linhas de saldo/depósito
    const open = date(m.open !== undefined ? r[m.open] : '') || new Date().toISOString();
    out.push({ id: uid(), accountId, symbol: base(sym), side: /sell|venda|short|^s$/.test(sideTxt) ? 'Venda' : 'Compra', open, close: date(m.close !== undefined ? r[m.close] : '') || undefined,
      qty: Math.abs(num(m.qty !== undefined ? r[m.qty] : '1')) || 1, entry: num(r[m.entry ?? -1]) || undefined, exit: num(r[m.exit ?? -1]) || undefined,
      sl: num(r[m.sl ?? -1]) || undefined, tp: num(r[m.tp ?? -1]) || undefined, pnl: p, fees: Math.abs(num(r[m.fees ?? -1]) || 0),
      mistakes: [], tags: [], images: [], source: 'csv', extId: `csv:${sym}:${open}:${p}` });
  }
  return out;
}

export function addImported(list: Trade[]) {
  const have = new Set(getData().trades.map((t) => t.extId).filter(Boolean));
  const fresh = list.filter((t) => !t.extId || !have.has(t.extId));
  update((d) => ({ ...d, trades: [...d.trades, ...fresh] }));
  return fresh.length;
}

export const accountLabel = (a: Account | undefined) => a?.name ?? 'Sem conta';

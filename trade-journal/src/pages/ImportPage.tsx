import { useState } from 'react';
import { Download, FileUp, RefreshCw } from 'lucide-react';
import { useData } from '../lib/store';
import { addImported, csvToTrades, parseAny, syncApex } from '../lib/importers';
import { Card, Field } from '../components/ui';

export default function ImportPage() {
  const d = useData();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [acc, setAcc] = useState(d.accounts[0]?.id ?? '');
  const apex = async () => { setBusy(true); const r = await syncApex(365); setBusy(false); setMsg(r.error ?? `${r.added} operações novas de ${r.accounts} conta(s) do Apex.`); };
  const csv = async () => {
    let file: { name: string; text: string } | null = null;
    if (window.tj) file = await window.tj.openFile();
    else file = await new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.xml,.html,.htm,.csv,.txt'; i.onchange = async () => { const f = i.files?.[0]; res(f ? { name: f.name, text: await f.text() } : null); }; i.click(); });
    if (!file) return;
    const trades = csvToTrades(parseAny(file.name, file.text), acc);
    setMsg(trades.length ? `${addImported(trades)} operações importadas de ${file.name}.` : `Não reconheci as colunas de ${file.name}. Precisa ter pelo menos "Símbolo/Symbol" e "Lucro/Profit".`);
  };
  return (
    <div className="page narrow">
      <Card title="Do Apex (automático)">
        <p className="muted">Com o Apex aberto neste PC, o diário puxa o histórico de <b>todas as contas</b> (MT5 e as próximas, como cTrader) e cria as contas sozinho. Fica ligado: a cada 5 minutos ele busca operações novas.</p>
        <button className="primary" onClick={() => void apex()} disabled={busy}><RefreshCw size={15} /> {busy ? 'Buscando…' : 'Buscar agora no Apex'}</button>
      </Card>
      <Card title="De arquivo (MT5, cTrader, Tradovate…)">
        <p className="muted"><b>MT5:</b> na aba Histórico, clique com o botão direito › <b>Relatório</b> › salve em <b>XML</b> ou <b>HTML</b> e escolha o arquivo aqui. Também lê CSV do <b>cTrader</b> (History › Export), <b>Tradovate</b>, <b>Rithmic</b> e <b>NinjaTrader</b>. As colunas são reconhecidas pelo nome, em português ou inglês. Operações repetidas não entram duas vezes.</p>
        <div className="form-grid"><Field label="Conta das operações" span={3}><select value={acc} onChange={(e) => setAcc(e.target.value)}><option value="">Sem conta</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field></div>
        <button className="primary" onClick={() => void csv()}><FileUp size={15} /> Escolher arquivo</button>
      </Card>
      {msg && <div className="note">{msg}</div>}
      <Card title="Modelo de planilha">
        <p className="muted">Se a sua plataforma não exporta, use este modelo no Excel e importe.</p>
        <button className="ghost" onClick={() => { const t = 'Data;Símbolo;Tipo;Lote;Preço;Preço de fechamento;Lucro;Comissão\n2026-11-28 10:15;XAUUSD;Compra;0.5;3650.10;3655.40;265.00;3.50\n'; if (window.tj) void window.tj.saveFile('modelo-trade-journal.csv', t); else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t])); a.download = 'modelo-trade-journal.csv'; a.click(); } }}><Download size={15} /> Baixar modelo</button>
      </Card>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { setTopClean, useTopClean } from '../lib/topClean';
import { setUiNova, useUiNova } from '../lib/uiNova';
import type { ReactNode } from 'react';
import { CandlestickChart, Gauge, Info, Keyboard, Monitor, Receipt, Settings2, Shield, Smartphone, Wallet, X } from 'lucide-react';
import MobilePanel from './MobilePanel';
import TerminalSwitcher from './TerminalSwitcher';
import { DEFAULT_GUARD, loadGuard, saveGuard, type GuardSettings } from '../lib/guard';

export type Section = 'geral' | 'grafico' | 'boleta' | 'guarda' | 'contas' | 'celular' | 'desempenho' | 'atalhos' | 'sobre';

interface Props {
  version: string;
  theme: 'dark' | 'light';
  onTheme: (theme: 'dark' | 'light') => void;
  look: 'atual' | 'limpo';
  bigPrice: boolean;
  onBigPrice: (on: boolean) => void;
  onLook: (look: 'atual' | 'limpo') => void;
  onChartSettings: () => void;
  onBoletaWidth: () => void;
  onResetWorkspace: () => void;
  onLayouts: () => void;
  connected: boolean;
  onClose: () => void;
  initialSection?: Section;
}

const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: 'geral', label: 'Geral', icon: <Settings2 size={15} /> },
  { id: 'grafico', label: 'Gráfico', icon: <CandlestickChart size={15} /> },
  { id: 'boleta', label: 'Boleta', icon: <Receipt size={15} /> },
  { id: 'guarda', label: 'Guarda-costas', icon: <Shield size={15} /> },
  { id: 'contas', label: 'Contas e MT5', icon: <Wallet size={15} /> },
  { id: 'celular', label: 'Apex no celular', icon: <Smartphone size={15} /> },
  { id: 'desempenho', label: 'Desempenho', icon: <Gauge size={15} /> },
  { id: 'atalhos', label: 'Atalhos', icon: <Keyboard size={15} /> },
  { id: 'sobre', label: 'Sobre', icon: <Info size={15} /> },
];

const SHORTCUTS: [string, string][] = [
  ['Ctrl + K', 'Comandos e ativos (layouts, boleta, períodos, telas)'],
  ['Digitar letras', 'Busca de ativo com o texto (como no TradingView)'],
  ['Alt + 1 … 9', 'Trocar de layout salvo'],
  ['Alt + R', 'Escala automática do gráfico'],
  ['Alt + I', 'Inverter a escala'],
  ['Esc', 'Fechar menus e janelas'],
  ['Clique direito no gráfico', 'Ordem limite/stop naquele preço (preenche a boleta)'],
];

const Row = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => (
  <div className="st-row"><div><strong>{title}</strong>{text && <span>{text}</span>}</div>{children && <div className="st-ctl">{children}</div>}</div>
);

/** Ordens diretas (Apex 2.0): o conector envia ao MT5 sem EA. Vale para todas as contas deste PC. */
function DirectOrdersRow() {
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState('');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let cancelled = false; let timer = 0;
    const load = (n: number) => {
      void fetch('http://127.0.0.1:8765/api/direct/settings', { signal: AbortSignal.timeout(6000) })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: { enabled?: boolean }) => { if (!cancelled) { setOn(Boolean(d.enabled)); setFailed(false); } })
        .catch(() => { if (cancelled) return; if (n < 5) timer = window.setTimeout(() => load(n + 1), 2000); else setFailed(true); });
    };
    load(0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [tries]);
  const toggle = async () => {
    if (on === null) return;
    const next = !on;
    if (!next && !window.confirm('Desligar as ordens diretas? A boleta volta a depender da BoletaRisco aberta no gráfico de cada ativo.')) return;
    try {
      const r = await fetch('http://127.0.0.1:8765/api/direct/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: next }), signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error();
      setOn(next); setMsg(next ? 'Ligado: as ordens saem direto pelo Apex.' : 'Desligado: as ordens voltam para a BoletaRisco.');
    } catch { setMsg('Não foi possível falar com o conector agora. Tente de novo em alguns segundos.'); }
  };
  const text = on === null
    ? (failed ? 'Não consegui ler esta opção agora (o conector está ocupado ligando o MT5). O padrão é LIGADO.' : 'Lendo…')
    : `${on ? 'Ligado: o Apex manda a ordem direto ao MT5, em qualquer ativo, sem BoletaRisco no gráfico.' : 'Desligado: as ordens saem pela BoletaRisco aberta no gráfico de cada ativo.'} O MT5 precisa estar com o botão Algo Trading ligado. Fechar posições e cancelar pendentes (Zerar tudo) sempre funcionam.${msg ? ` ${msg}` : ''}`;
  return (
    <Row title="Ordens diretas (sem EA)" text={text}>
      {on === null && failed ? <button className="secondary-button" onClick={() => { setFailed(false); setTries((t) => t + 1); }}>Tentar de novo</button>
        : <button className={`st-switch ${on ? 'on' : ''}`} role="switch" aria-checked={Boolean(on)} disabled={on === null} onClick={() => void toggle()}><i /></button>}
    </Row>
  );
}

/** Trava do dia: o plano é opcional; ligado aqui, nenhuma ordem sai sem ele. */
function RequirePlanRow() {
  const api = typeof window !== 'undefined' ? window.apexDesktop?.dayplan : undefined;
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { void api?.settings?.().then((r) => { if (r.ok) setOn(r.data.requirePlan); }).catch(() => undefined); }, [api]);
  if (!api?.settings) return null;
  const toggle = async () => { const r = await api.settings!({ requirePlan: !on }); if (r.ok) setOn(r.data.requirePlan); };
  return (
    <Row title="Exigir o plano do dia antes de operar" text={on ? 'Ligado: sem definir a perda máxima do dia, nenhuma ordem sai (o Plano do dia abre ao iniciar).' : 'Desligado: o Plano do dia é opcional. Se você definir um plano, ele trava a conta ao bater a perda ou a meta.'}>
      <button className={`st-switch ${on ? 'on' : ''}`} role="switch" aria-checked={Boolean(on)} disabled={on === null} onClick={() => void toggle()}><i /></button>
    </Row>
  );
}

function NovaRow() {
  const on = useUiNova();
  return (
    <Row title="Visual novo (Apex 2.1)" text={on ? 'Ligado: ativo e tempo gráfico no topo, cartão da conta, lista por grupos, posições com botões em cada linha e barra de status com cada conta. As cores novas ficam em Tema › Apex Claro / Apex Escuro.' : 'Desligado: volta à organização do Apex 2.0.'}>
      <button className={`st-switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} onClick={() => setUiNova(!on)}><i /></button>
    </Row>
  );
}

function TopCleanRow() {
  const on = useTopClean();
  return (
    <Row title="Topo limpo" text={on ? 'Ligado: no topo ficam só o patrimônio e o resultado aberto, e os botões viram ícones (o nome aparece ao passar o mouse).' : 'Desligado: o topo mostra todos os números da conta, a rota das ordens e os nomes dos botões.'}>
      <button className={`st-switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} onClick={() => setTopClean(!on)}><i /></button>
    </Row>
  );
}

/** Configurações organizadas por assunto (menu à esquerda). */
export default function SettingsDialog(props: Props) {
  const [section, setSection] = useState<Section>(props.initialSection ?? 'geral');
  const [guard, setGuardState] = useState<GuardSettings>(loadGuard);
  const setGuard = (patch: Partial<GuardSettings>) => { const next = { ...guard, ...patch }; setGuardState(next); saveGuard(next); };
  const numInput = (value: number, onChange: (v: number) => void, unit: string) => (
    <label className="st-num"><input inputMode="numeric" value={value || ''} placeholder="0" onChange={(e) => onChange(Math.max(0, Math.round(Number(e.target.value.replace(',', '.')) || 0)))} /><span>{unit}</span></label>
  );
  const desktop = typeof window !== 'undefined' ? window.apexDesktop : undefined;
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <section className="st" role="dialog" aria-label="Configurações">
        <nav className="st-nav" aria-label="Seções">
          <div className="st-brand"><span className="eyebrow">APEX TERMINAL</span><b>Configurações</b></div>
          {SECTIONS.map((s) => <button key={s.id} className={section === s.id ? 'on' : ''} onClick={() => setSection(s.id)}>{s.icon}{s.label}</button>)}
        </nav>
        <div className="st-body">
          <header><h3>{SECTIONS.find((s) => s.id === section)?.label}</h3><button className="icon-button" onClick={props.onClose} aria-label="Fechar configurações"><X size={16} /></button></header>
          {section === 'geral' && <>
            <Row title="Tema" text="Cores do Apex. Cada tema guarda as suas cores do gráfico.">
              <div className="st-seg"><button className={props.theme === 'dark' ? 'on' : ''} onClick={() => props.onTheme('dark')}>Escuro</button><button className={props.theme === 'light' ? 'on' : ''} onClick={() => props.onTheme('light')}>Claro</button></div>
            </Row>
            <Row title="Visual" text="Limpo: barras planas, fundo liso sem grade e vela de alta vazada (estilo Open Market). Voltar ao Atual devolve as suas cores.">
              <div className="st-seg"><button className={props.look === 'atual' ? 'on' : ''} onClick={() => props.onLook('atual')}>Atual</button><button className={props.look === 'limpo' ? 'on' : ''} onClick={() => props.onLook('limpo')}>Limpo</button></div>
            </Row>
            <NovaRow />
            <TopCleanRow />
            <Row title="Layouts salvos" text="Foco, Duas contas, Análise, Execução e os seus. Troque com Alt+1…9 ou pelo botão Layout."><button className="secondary-button" onClick={props.onLayouts}>Abrir</button></Row>
            <Row title="Restaurar layout inicial" text="Volta para um gráfico só (os desenhos continuam salvos)."><button className="danger-button" onClick={props.onResetWorkspace}>Restaurar</button></Row>
          </>}
          {section === 'grafico' && <>
            <Row title="Configurações do gráfico" text="Velas, linha de status, escalas, fundo, grade, mira e operações do MT5 no gráfico."><button className="secondary-button" onClick={props.onChartSettings}>Abrir</button></Row>
            <Row title="Preço grande no canto" text="Mostra o preço em letras grandes e a variação do dia no canto esquerdo (com um gráfico só na tela).">
              <button className={`st-switch ${props.bigPrice ? 'on' : ''}`} role="switch" aria-checked={props.bigPrice} onClick={() => props.onBigPrice(!props.bigPrice)}><i /></button>
            </Row>
            <Row title="Estudos" text="Killzones, PDH/PDL, FVG, notícias e médias ficam no botão Estudos da barra de cima." />
            <Row title="Desenhos" text="Ficam salvos por ativo neste computador e aparecem em todos os períodos." />
          </>}
          {section === 'boleta' && <>
            <DirectOrdersRow />
            <RequirePlanRow />
            <Row title="Boleta 2.0" text="Risco primeiro: você escolhe quanto aceita perder, o stop (automático pelo ATR ou no preço) e o alvo em R. O lote sai sozinho para cada conta. Shift+B compra e Shift+S vende (fora dos campos de texto)." />
            <Row title="Várias contas de uma vez" text="Em “Executar em”, marque uma ou mais contas: a mesma ordem sai em todas, cada uma com o lote do risco dela (em % o risco acompanha o saldo de cada conta)." />
            <Row title="Gráfico de uma corretora, ordem em outra" text="O preço vem do gráfico que você está olhando (ex.: OANDA) e a ordem sai nas contas marcadas. Stop e alvo vão como distância, ajustados ao preço de cada conta. As ordens das outras contas aparecem no gráfico com a etiqueta da conta e dá para arrastar." />
            <Row title="Largura" text="Arraste a borda esquerda da boleta para ajustar (duplo clique volta ao padrão)."><button className="secondary-button" onClick={props.onBoletaWidth}>Padrão (340 px)</button></Row>
            <Row title="Prévia no gráfico" text="O olho no topo da boleta mostra entrada, stop e alvo no gráfico antes de enviar, com o valor em US$ e o R. Arraste o stop ou o alvo para mudar; arraste a entrada para virar ordem limite ou stop. Nada é enviado até você clicar em Comprar ou Vender." />
          </>}
          {section === 'guarda' && <>
            <Row title="Guarda-costas" text="Regras de disciplina que o Apex cumpre antes de cada entrada (boleta e Ctrl+K). Contadas por conta, no dia do servidor da corretora. A Trava do dia (topo do Apex) continua valendo por cima.">
              <button className={`st-switch ${guard.enabled ? 'on' : ''}`} role="switch" aria-checked={guard.enabled} onClick={() => setGuard({ enabled: !guard.enabled })}><i /></button>
            </Row>
            <Row title="Parar depois de N losses no dia" text="Ao bater o número de trades perdedores, novas entradas ficam bloqueadas até o dia seguinte. 0 = sem limite.">{numInput(guard.maxLosses, (maxLosses) => setGuard({ maxLosses }), 'losses')}</Row>
            <Row title="Máximo de entradas por dia" text="Evita o excesso de trades (overtrading). 0 = sem limite.">{numInput(guard.maxTrades, (maxTrades) => setGuard({ maxTrades }), 'trades')}</Row>
            <Row title="Pausa depois de um loss" text="Bloqueia novas entradas por alguns minutos depois de fechar no prejuízo (corta o trade de vingança). 0 = sem pausa.">{numInput(guard.cooldownMin, (cooldownMin) => setGuard({ cooldownMin }), 'min')}</Row>
            <Row title="Risco máximo por trade" text="Se o risco da boleta passar disso, a entrada não sai. Use o limite da sua mesa (ex.: Bootcamp). 0 = sem limite.">{numInput(guard.maxRisk, (maxRisk) => setGuard({ maxRisk }), 'US$')}</Row>
            <Row title="Bloquear entrada sem stop" text="Com risco, o stop automático conta como stop. Com lote fixo, precisa digitar o stop.">
              <button className={`st-switch ${guard.requireStop ? 'on' : ''}`} role="switch" aria-checked={guard.requireStop} onClick={() => setGuard({ requireStop: !guard.requireStop })}><i /></button>
            </Row>
            <Row title="Checklist antes de entrar" text="Pede para marcar cada item antes de confirmar a ordem (mesmo com 1 clique ligado). Um item por linha.">
              <button className={`st-switch ${guard.checklistOn ? 'on' : ''}`} role="switch" aria-checked={guard.checklistOn} onClick={() => setGuard({ checklistOn: !guard.checklistOn })}><i /></button>
            </Row>
            {guard.checklistOn && <textarea className="st-area" rows={5} value={guard.checklist.join('\n')} onChange={(e) => setGuard({ checklist: e.target.value.split('\n').map((x) => x.trimStart()).filter((x, i, all) => x || i < all.length - 1) })} />}
            <Row title="Restaurar padrão" text="Parar com 2 losses, máximo de 3 trades, pausa de 15 min, exigir stop."><button className="secondary-button" onClick={() => { const next = { ...DEFAULT_GUARD, enabled: guard.enabled }; setGuardState(next); saveGuard(next); }}>Restaurar</button></Row>
          </>}
          {section === 'contas' && <>
            <Row title="MT5 e contas" text="Cada corretora ou mesa tem o seu MT5. Em Gerenciar, marque os MT5 (um MT5 aberto aparece sozinho em Encontrados) e clique em Salvar. Depois use a chave ao lado de cada um para ele entrar sozinho na conta. O mesmo painel abre pelo menu da conta, no topo." />
            <div className="st-term"><TerminalSwitcher connected={props.connected} onActivated={() => window.dispatchEvent(new CustomEvent('apex:account-switched'))} /></div>
            <Row title="Conexão" text={props.connected ? 'Conectado ao MetaTrader 5.' : 'Sem conexão com o MT5: o Apex mostra dados de demonstração.'}><span className={`st-pill ${props.connected ? 'ok' : ''}`}>{props.connected ? 'Conectado' : 'Desconectado'}</span></Row>
            {desktop && <Row title="Conector e BoletaRisco (opcional)" text="Registros do conector (para suporte), configuração e os arquivos da EA, se você ainda quiser usar a BoletaRisco.">
              <button className="secondary-button" onClick={() => void desktop.openEaFolder()}>Pasta da EA</button>
              <button className="secondary-button" onClick={() => void desktop.openConfig()}>Configuração</button>
              <button className="secondary-button" onClick={() => void desktop.openLogs()}>Registros</button>
            </Row>}
          </>}
          {section === 'celular' && <MobilePanel />}
          {section === 'desempenho' && <>
            <Row title="Atualização" text="Preço, vela, posições, saldo e margem atualizam a cada tick que o MT5 entrega, desenhados no quadro seguinte da tela. Sem atraso proposital e sem modo econômico."><span className="st-pill ok">TEMPO REAL · a cada tick</span></Row>
            <Row title="Notebook travando?" text="Deixe os MT5 escondidos (menu da conta) e use menos gráficos na tela. O tempo real continua igual." />
          </>}
          {section === 'atalhos' && <div className="st-keys">
            {SHORTCUTS.map(([k, d]) => <div key={k}><kbd>{k}</kbd><span>{d}</span></div>)}
          </div>}
          {section === 'sobre' && <>
            <Row title="Versão" text={`Apex ${props.version}`}><Monitor size={16} /></Row>
            <Row title="Armazenamento local" text="Layouts, desenhos, lista de ativos e preferências ficam salvos neste computador. Senhas de conta ficam criptografadas pelo Windows." />
          </>}
        </div>
      </section>
    </div>
  );
}

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { MobileState, TailscaleState } from '../desktop';

const KINDS: [string, string][] = [
  ['opened', 'Operação aberta ou ordem executada'], ['closed', 'Operação fechada (com o resultado)'], ['stop', 'Stop ou alvo movido, zero a zero'],
  ['partial', 'Parcial feita'], ['r1', 'Chegou a +1R'], ['pending', 'Ordem pendente criada ou cancelada'], ['daily', 'Perto da perda diária da mesa (50% e 80%)'],
];

const Row = ({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) => (
  <div className="st-row"><div><strong>{title}</strong>{text && <span>{text}</span>}</div>{children && <div className="st-ctl">{children}</div>}</div>
);

/** Configurações → Apex no celular: PIN, rede privada (Tailscale), avisos no app e no Telegram, aparelhos. */
export default function MobilePanel() {
  const m = window.apexDesktop?.mobile;
  const [st, setSt] = useState<MobileState | null>(null);
  const [ts, setTs] = useState<TailscaleState | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pin, setPin] = useState('');
  const [tg, setTg] = useState('');
  const [busy, setBusy] = useState('');
  const [qr, setQr] = useState('');
  const [httpsLink, setHttpsLink] = useState('');

  const apply = (r: { ok: true; data: MobileState } | { ok: false; message: string }, okText?: string) => {
    if (r.ok) { setSt(r.data); if (okText) setMsg({ ok: true, text: okText }); } else setMsg({ ok: false, text: r.message });
  };
  useEffect(() => {
    if (!m) return;
    void m.get().then((r) => apply(r));
    void m.tailscale().then((r) => { if (r.ok) setTs(r.data); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!m || !st?.url) { setQr(''); return; }
    void m.qr(st.url).then((r) => { if (r.ok) setQr(r.data); });
  }, [st?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!m) return <Row title="Apex no celular" text="Disponível no Apex instalado no Windows (o celular conversa com o Apex do seu PC)." />;
  if (!st) return <Row title="Apex no celular" text="Carregando…" />;

  const step = async (name: string, fn: () => Promise<void>) => { setBusy(name); setMsg(null); try { await fn(); } finally { setBusy(''); } };
  const publish = () => step('publish', async () => {
    // Publicar já liga o Apex no celular (se ainda estiver desligado).
    if (!st.enabled) { const on = await m.enable(true); if (!on.ok) { setMsg({ ok: false, text: on.message }); return; } setSt(on.data); }
    const r = await m.publish();
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    const d = r.data;
    if (d.ok) { setHttpsLink(''); const g = await m.get(); apply(g, 'Pronto: aponte a câmera do celular para o QR code.'); }
    else { setHttpsLink(d.need === 'https' && d.link ? d.link : ''); setMsg({ ok: false, text: d.message ?? 'Não foi possível publicar.' }); }
    const t = await m.tailscale(); if (t.ok) setTs(t.data);
  });

  return (
    <div className="mob">
      <p className="mob-lead">Acompanhe e opere pelo celular (Android e iPhone). O Apex continua rodando aqui no PC com o MT5; o celular entra pela sua rede privada do Tailscale, com PIN. Nada fica aberto para a internet.</p>

      <h5 className="mob-h">1 · PIN e acesso</h5>
      <Row title={st.pinSet ? 'Trocar o PIN' : 'Criar o PIN'} text={st.pinSet ? 'Trocar o PIN desconecta todos os celulares.' : 'De 4 a 8 números. O celular pede o PIN para entrar e depois de 5 min fora do app.'}>
        <input className="mob-pin" type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="PIN" aria-label="PIN" />
        <button className="secondary-button" disabled={pin.length < 4} onClick={() => step('pin', async () => { apply(await m.setPin(pin), 'PIN salvo.'); setPin(''); })}>{st.pinSet ? 'Trocar' : 'Criar'}</button>
      </Row>
      <Row title="Apex no celular" text={st.enabled ? (st.running ? 'Ligado: o celular pode entrar.' : 'Ligado, mas sem servidor (reinicie o Apex).') : 'Desligado: nenhum celular entra.'}>
        <button className={`st-switch ${st.enabled ? 'on' : ''}`} role="switch" aria-checked={st.enabled} disabled={!st.pinSet || busy === 'enable'} onClick={() => step('enable', async () => apply(await m.enable(!st.enabled)))}><i /></button>
      </Row>
      <Row title="Permitir ordens pelo celular" text="Comprar, vender, zero a zero, parcial, mover stop e alvo, fechar. Desligado, o celular só acompanha. As ordens saem direto pelo Apex do PC, com as mesmas travas.">
        <button className={`st-switch ${st.allowTrading ? 'on' : ''}`} role="switch" aria-checked={st.allowTrading} onClick={() => step('trade', async () => apply(await m.update({ allowTrading: !st.allowTrading })))}><i /></button>
      </Row>

      <h5 className="mob-h">2 · Rede privada (Tailscale)</h5>
      <Row title="Tailscale neste PC" text={!ts ? 'Verificando…' : !ts.installed ? 'Não instalado. Instale no PC e no celular e entre com a mesma conta (dá para usar o Google).' : !ts.running ? 'Instalado, mas desligado ou sem login. Abra o Tailscale e entre na sua conta.' : `Conectado como ${ts.dnsName}.`}>
        {ts && !ts.installed && <button className="secondary-button" onClick={() => void window.apexDesktop?.openExternal?.('https://tailscale.com/download')}>Baixar o Tailscale</button>}
        <button className="secondary-button" onClick={() => void m.tailscale().then((r) => { if (r.ok) setTs(r.data); })}>Verificar</button>
      </Row>
      <Row title="Publicar para o celular" text={!st.pinSet ? 'Crie o PIN primeiro (item 1).' : st.url ? <>Endereço: <b className="mob-url">{st.url}</b></> : 'Liga o Apex no celular e cria o endereço seguro (HTTPS) que só os seus aparelhos do Tailscale abrem.'}>
        <button className="secondary-button mob-primary" disabled={!st.pinSet || !ts?.running || busy === 'publish'} onClick={() => void publish()}>{busy === 'publish' ? 'Publicando…' : st.url ? 'Publicar de novo' : 'Publicar'}</button>
        {st.url && <button className="secondary-button" onClick={() => step('unpub', async () => apply(await m.unpublish(), 'Endereço retirado.'))}>Retirar</button>}
      </Row>
      {st.url && <Row title="Apex online no navegador (só análise)" text={<>Em qualquer computador (Windows ou Linux) com o Tailscale ligado na mesma conta, abra <b className="mob-url">{`${st.url.replace(/\/$/, '')}/web/`}</b> e digite o mesmo PIN. Abre a tela completa do Apex, com as velas das suas contas; ordens só aqui no PC.</>}>
        <button className="secondary-button" onClick={() => { void navigator.clipboard.writeText(`${(st.url ?? '').replace(/\/$/, '')}/web/`).then(() => setMsg({ ok: true, text: 'Endereço do Apex online copiado.' })).catch(() => setMsg({ ok: false, text: 'Não deu para copiar.' })); }}>Copiar endereço</button>
      </Row>}
      {httpsLink && <div className="mob-note">Falta um clique: ligue o HTTPS na sua rede do Tailscale. <button className="secondary-button" onClick={() => void window.apexDesktop?.openExternal?.(httpsLink)}>Abrir o site do Tailscale</button> Depois volte aqui e clique em Publicar.</div>}
      {st.url && qr && <div className="mob-qr">
        <img src={qr} alt="QR code com o endereço do Apex Móvel" width={168} height={168} />
        <ol>
          <li>No celular, abra o Tailscale e confira que está conectado.</li>
          <li>Aponte a câmera para o QR code (ou digite o endereço).</li>
          <li>Digite o PIN.</li>
          <li><b>Android (Chrome):</b> ⋮ → Adicionar à tela inicial. <b>iPhone (Safari):</b> Compartilhar → Adicionar à Tela de Início.</li>
          <li>Abra pelo ícone, vá em <b>Avisos</b> e toque em <b>Ligar avisos</b>.</li>
        </ol>
        <button className="secondary-button" onClick={() => { void navigator.clipboard.writeText(st.url ?? '').then(() => setMsg({ ok: true, text: 'Endereço copiado.' })).catch(() => setMsg({ ok: false, text: 'Não deu para copiar.' })); }}>Copiar endereço</button>
      </div>}

      <h5 className="mob-h">3 · Avisos no Telegram</h5>
      <Row title="Robô do Telegram" text={st.telegram.linked ? '✓ Ligado: os avisos chegam no seu Telegram.' : st.telegram.configured ? 'Código salvo. Falta conectar: clique em Conectar e toque em Começar no seu robô.' : <>No Telegram, abra o <b>@BotFather</b>, mande <b>/newbot</b>, escolha um nome e copie o código que ele dá. Cole aqui.</>}>
        <input className="mob-tg" type="password" autoComplete="off" value={tg} onChange={(e) => setTg(e.target.value.trim())} placeholder={st.telegram.configured ? 'código salvo (criptografado)' : '123456789:AA…'} aria-label="Código do robô" />
        <button className="secondary-button" disabled={!tg} onClick={() => step('tg', async () => { apply(await m.telegramSave(tg), 'Código salvo. Agora clique em Conectar.'); setTg(''); })}>Salvar</button>
      </Row>
      {st.telegram.configured && <Row title="Conectar o seu Telegram" text="Clique em Conectar, abra o seu robô no Telegram e toque em Começar (/start). O Apex espera até 90 s.">
        <button className="secondary-button mob-primary" disabled={busy === 'connect'} onClick={() => step('connect', async () => {
          const r = await m.telegramConnect();
          if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
          setMsg({ ok: r.data.ok, text: r.data.ok ? `Ligado ao @${r.data.bot}. Mandei uma mensagem de boas-vindas.` : r.data.message ?? 'Não recebi o /start.' });
          apply(await m.get());
        })}>{busy === 'connect' ? 'Esperando o /start…' : st.telegram.linked ? 'Reconectar' : 'Conectar'}</button>
        {st.telegram.linked && <button className="secondary-button" onClick={() => step('tgtest', async () => { const r = await m.telegramTest(); setMsg(r.ok ? { ok: true, text: 'Teste enviado ao Telegram.' } : { ok: false, text: r.message }); })}>Testar</button>}
      </Row>}

      <h5 className="mob-h">4 · Quais avisos</h5>
      <div className="mob-kinds">{KINDS.map(([k, label]) => (
        <label key={k}><input type="checkbox" checked={st.events[k] !== false} onChange={(e) => step('ev', async () => apply(await m.update({ events: { [k]: e.target.checked } })))} />{label}</label>))}
        <span>Valem para o app no celular e para o Telegram. A perda diária usa as regras da mesa configuradas no Apex.</span>
      </div>

      <h5 className="mob-h">5 · Aparelhos conectados</h5>
      {st.devices.length === 0 ? <Row title="Nenhum celular ainda" text="Quando você entrar com o PIN, o aparelho aparece aqui." />
        : st.devices.map((d) => (
          <Row key={d.id} title={d.name} text={`Entrou em ${new Date(d.created).toLocaleDateString('pt-BR')} · visto ${new Date(d.seen).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${d.push ? ' · avisos no app ligados' : ''}`}>
            <button className="danger-button" onClick={() => step('rev', async () => apply(await m.revoke(d.id), 'Aparelho desconectado.'))}>Desconectar</button>
          </Row>))}

      {msg && <p className={`mob-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
    </div>
  );
}

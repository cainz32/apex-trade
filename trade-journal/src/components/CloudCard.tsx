import { useState, useSyncExternalStore } from 'react';
import { Camera, Cloud, CloudOff, LogOut, RefreshCw, Settings, UserRound } from 'lucide-react';
import { setSettings, useData } from '../lib/store';
import { changePassword, cloudAvailable, cloudState, deleteAccount, onCloud, resetPassword, signIn, signOut, signUp, syncNow } from '../lib/cloud';

export const useCloud = () => useSyncExternalStore(onCloud, cloudState, cloudState);

/** Entrar / criar conta. compact = dentro da tela de boas-vindas. */
export function CloudLogin({ onDone }: { onDone?: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [pass, setPass] = useState(''); const [name, setName] = useState('');
  const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const go = async () => {
    if (!email.includes('@') || pass.length < 6) { setNote('Digite seu e-mail e uma senha com 6 caracteres ou mais.'); return; }
    setBusy(true); setNote('');
    const err = mode === 'in' ? await signIn(email, pass) : await signUp(email, pass);
    setBusy(false);
    if (err) { setNote(err); return; }
    if (mode === 'up' && name.trim()) setSettings({ name: name.trim() });
    onDone?.();
    dispatchEvent(new Event('tj:hello'));
  };
  return (
    <form className="cl-form" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <div className="seg">{(['in', 'up'] as const).map((m) => <button key={m} type="button" className={mode === m ? 'on' : ''} onClick={() => { setMode(m); setNote(''); }}>{m === 'in' ? 'Entrar' : 'Criar conta'}</button>)}</div>
      {mode === 'up' && <input autoComplete="given-name" placeholder="Seu nome (aparece na saudação)" value={name} onChange={(e) => setName(e.target.value)} />}
      <input type="email" autoComplete="email" placeholder="seu@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder={mode === 'in' ? 'Senha' : 'Crie uma senha (6+ caracteres)'} value={pass} onChange={(e) => setPass(e.target.value)} />
      <button className="primary" disabled={busy}>{busy ? 'Aguarde…' : mode === 'in' ? 'Entrar' : 'Criar minha conta'}</button>
      {mode === 'in' && <button type="button" className="link sm" onClick={() => void (async () => { if (!email.includes('@')) { setNote('Digite o e-mail primeiro.'); return; } setNote(await resetPassword(email)); })()}>Esqueci a senha</button>}
      {note && <small className="cl-note">{note}</small>}
    </form>
  );
}

/** Cartão das Configurações: estado da conta, sincronizar, trocar senha, sair. */
export default function CloudCard() {
  const c = useCloud();
  const [pw, setPw] = useState(''); const [note, setNote] = useState('');
  if (!cloudAvailable) return null;
  const when = c.last ? new Date(c.last).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className="card cl-card">
      <h3><span className="cl-t">{c.user ? <Cloud size={16} /> : <CloudOff size={16} />} Conta na nuvem</span>{c.user && <span className={`cl-dot ${c.status}`}>{c.status === 'syncing' ? 'Sincronizando…' : c.status === 'error' ? 'Erro ao sincronizar' : c.status === 'offline' ? 'Sem internet (envia depois)' : when ? `Em dia · ${when}` : 'Conectado'}</span>}</h3>
      {!c.user ? <>
        <p className="muted">Entre para acessar o seu diário de qualquer lugar: PC, celular ou outro computador. Cada pessoa vê só os dados dela.</p>
        <CloudLogin />
      </> : <>
        <p className="muted">Entrou como <b>{c.user.email}</b>. Tudo o que você registra aqui aparece nos outros aparelhos em que você entrar com este e-mail.</p>
        {c.error && c.status === 'error' && <p className="neg">{c.error}</p>}
        <div className="row-btns">
          <button className="ghost" onClick={() => void syncNow()}><RefreshCw size={14} /> Sincronizar agora</button>
          <button className="ghost" onClick={() => { if (confirm('Sair desta conta? Os dados saem deste aparelho, mas continuam na sua conta.')) void signOut(true); }}><LogOut size={14} /> Sair</button>
        </div>
        <div className="cl-pw"><input type="password" autoComplete="new-password" placeholder="Nova senha" value={pw} onChange={(e) => setPw(e.target.value)} /><button className="ghost" disabled={pw.length < 6} onClick={() => void changePassword(pw).then((e) => { setNote(e ?? 'Senha trocada.'); setPw(''); })}>Trocar senha</button></div>
        {note && <small className="muted">{note}</small>}
        <button className="link sm danger" onClick={() => { if (confirm('Apagar sua conta e TODOS os dados dela na nuvem? Não dá para desfazer.') && confirm('Tem certeza mesmo?')) void deleteAccount().then((e) => e && alert(e)); }}>Apagar minha conta</button>
      </>}
    </div>
  );
}

/** No site: sem conta, não entra. Toda visita sem login cai aqui (entrar ou criar conta). */
export function Welcome() {
  const c = useCloud();
  if (!cloudAvailable || c.user || window.tj?.web !== 'browser') return null;
  return (
    <div className="welcome-bg">
      {c.checked && <div className="welcome panel">
        <div className="wl-brand"><i className="mark" /><b>Trade<em>Review</em></b></div>
        <h2>Seu diário de trading, em qualquer lugar.</h2>
        <p className="muted">Registre operações, veja o gráfico de cada entrada e saída, acompanhe suas mesas e evolua. Entre ou crie sua conta grátis: seus dados são só seus.</p>
        <CloudLogin />
      </div>}
    </div>
  );
}

/** Ícone de perfil no topo: nome, e-mail, sincronizar, configurações e sair/trocar de conta. */
export function ProfileMenu({ onSettings }: { onSettings: () => void }) {
  const c = useCloud(); const d = useData();
  const [open, setOpen] = useState(false);
  if (!cloudAvailable) return null;
  const name = d.settings.name.trim();
  const initial = (name || c.user?.email || '?').charAt(0).toUpperCase();
  const pic = d.settings.avatar;
  const Av = ({ lg }: { lg?: boolean }) => pic ? <img className={`pf-av ${lg ? 'lg' : ''}`} src={pic} alt="" /> : <b className={`pf-av ${lg ? 'lg' : ''}`}>{initial}</b>;
  const pickPhoto = (f?: File) => {
    if (!f) return;
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = () => {
      const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
      const k = Math.max(S / img.width, S / img.height), w = img.width * k, h = img.height * k;
      cv.getContext('2d')!.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
      setSettings({ avatar: cv.toDataURL('image/jpeg', 0.82) }); URL.revokeObjectURL(url);
    };
    img.src = url;
  };
  const status = c.status === 'syncing' ? 'Sincronizando…' : c.status === 'error' ? 'Erro ao sincronizar' : c.status === 'offline' ? 'Sem internet' : 'Em dia';
  return (
    <div className="pf-wrap">
      <button className={`tn-btn pf-btn ${c.user ? `in ${c.status}` : ''}`} onClick={() => setOpen((o) => !o)} title={c.user ? `Conta: ${c.user.email}` : 'Entrar na conta'} aria-label="Perfil">
        {c.user ? <Av /> : <UserRound size={16} />}
      </button>
      {open && <>
        <div className="pf-shade" onClick={() => setOpen(false)} />
        <div className="pf-menu panel" role="menu">
          {c.user ? <>
            <div className="pf-head"><label className="pf-pic" title="Trocar foto"><Av lg /><i><Camera size={12} /></i><input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} /></label><div><strong>{name || 'Minha conta'}</strong><small className="muted">{c.user.email}</small><small className={`cl-dot ${c.status}`}>{status}</small></div></div>
            <label className="pf-item"><Camera size={15} /> {pic ? 'Trocar foto' : 'Colocar foto'}<input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} /></label>
            {pic && <button onClick={() => setSettings({ avatar: undefined })}><UserRound size={15} /> Tirar foto</button>}
            <button onClick={() => { void syncNow(); }}><RefreshCw size={15} /> Sincronizar agora</button>
            <button onClick={() => { setOpen(false); onSettings(); }}><Settings size={15} /> Configurações</button>
            <button className="danger" onClick={() => { if (confirm('Sair desta conta? Os dados saem deste aparelho, mas continuam na sua conta.')) { setOpen(false); void signOut(true); } }}><LogOut size={15} /> Sair / trocar de conta</button>
          </> : <>
            <div className="pf-head"><CloudOff size={18} /><div><strong>Sem conta</strong><small className="muted">Entre para usar em qualquer aparelho</small></div></div>
            <button onClick={() => { setOpen(false); onSettings(); }}><Cloud size={15} /> Entrar ou criar conta</button>
          </>}
        </div>
      </>}
    </div>
  );
}

import { memo } from 'react';

/** Ícone redondo do ativo (como na Open Market): ouro "Au", prata "Ag", moedas pelo símbolo (€, £, $…),
 *  cripto e índices com sigla. Só CSS e texto: leve, sem imagens para baixar. */
type Icon = { text: string; bg: string; fg: string };

const CCY: Record<string, Icon> = {
  EUR: { text: '€', bg: '#2f5bd3', fg: '#fff' },
  GBP: { text: '£', bg: '#7b3fbf', fg: '#fff' },
  USD: { text: '$', bg: '#1f9d55', fg: '#fff' },
  JPY: { text: '¥', bg: '#d03b3b', fg: '#fff' },
  CHF: { text: '₣', bg: '#e04848', fg: '#fff' },
  AUD: { text: 'A$', bg: '#1d7fbf', fg: '#fff' },
  NZD: { text: 'N$', bg: '#25303f', fg: '#fff' },
  CAD: { text: 'C$', bg: '#c8352e', fg: '#fff' },
  MXN: { text: '₱', bg: '#16825d', fg: '#fff' },
  ZAR: { text: 'R', bg: '#1b7a43', fg: '#fff' },
};

function iconFor(raw: string): Icon {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.startsWith('XAU') || s.startsWith('GOLD')) return { text: 'Au', bg: '#e9b949', fg: '#5a3d00' };
  if (s.startsWith('XAG') || s.startsWith('SILVER')) return { text: 'Ag', bg: '#c4cad3', fg: '#3a4350' };
  if (s.startsWith('XPT')) return { text: 'Pt', bg: '#a9b6c4', fg: '#2c3440' };
  if (s.startsWith('BTC')) return { text: '₿', bg: '#f7931a', fg: '#fff' };
  if (s.startsWith('ETH')) return { text: 'Ξ', bg: '#627eea', fg: '#fff' };
  if (s.startsWith('SOL')) return { text: 'S', bg: '#8b5cf6', fg: '#fff' };
  if (/^(US30|DJ|DOW|WS30)/.test(s)) return { text: 'DJ', bg: '#2b3a55', fg: '#fff' };
  if (/^(NAS|NDX|US100|USTEC|NQ)/.test(s)) return { text: 'NQ', bg: '#1f6feb', fg: '#fff' };
  if (/^(SPX|SP500|US500|ES)/.test(s)) return { text: 'SP', bg: '#c0392b', fg: '#fff' };
  if (/^(GER|DE40|DAX|DE30)/.test(s)) return { text: 'DE', bg: '#222', fg: '#ffce00' };
  if (/^(UK100|FTSE)/.test(s)) return { text: 'UK', bg: '#1d3c8f', fg: '#fff' };
  if (/^(JP225|NIK)/.test(s)) return { text: 'JP', bg: '#c8102e', fg: '#fff' };
  if (/^(USOIL|WTI|XTI|UKOIL|BRENT|XBR|OIL)/.test(s)) return { text: 'Oil', bg: '#2a2a2a', fg: '#f2c14e' };
  if (/^(XNG|NATGAS|NGAS)/.test(s)) return { text: 'Gás', bg: '#0e7490', fg: '#fff' };
  const base = s.slice(0, 3);
  if (CCY[base]) return CCY[base];
  return { text: s.slice(0, 2) || '?', bg: '#5b6577', fg: '#fff' };
}

function SymbolIcon({ symbol, size = 18 }: { symbol: string; size?: number }) {
  const icon = iconFor(symbol);
  return (
    <span className="sym-icon" aria-hidden="true"
      style={{ width: size, height: size, background: icon.bg, color: icon.fg, fontSize: Math.round(size * (icon.text.length > 2 ? 0.4 : icon.text.length > 1 ? 0.46 : 0.58)) }}>
      {icon.text}
    </span>
  );
}

export default memo(SymbolIcon);

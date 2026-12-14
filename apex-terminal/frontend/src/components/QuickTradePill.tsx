import { memo, useEffect, useState } from 'react';

interface Quote { symbol: string; bid: number | null; ask: number | null; digits: number; ready: boolean; oneClick: boolean }

/** Pílula de compra/venda no gráfico ativo: usa a boleta aberta (mesmo risco, stop, alvo e 1 clique).
 *  Só aparece quando a boleta está no mesmo ativo do gráfico. */
function QuickTradePill({ symbol }: { symbol: string }) {
  const [quote, setQuote] = useState<Quote | null>(null);
  useEffect(() => {
    const onQuote = (event: Event) => setQuote((event as CustomEvent<Quote | null>).detail);
    window.addEventListener('apex:boleta-quote', onQuote);
    window.dispatchEvent(new CustomEvent('apex:boleta-quote-ask'));
    return () => window.removeEventListener('apex:boleta-quote', onQuote);
  }, []);
  if (!quote || quote.symbol !== symbol) return null;
  // Passar o mouse em Vender/Comprar mostra no gráfico onde ficam stop e alvo daquele lado (prévia da boleta).
  const hover = (buy: boolean | null) => window.dispatchEvent(new CustomEvent('apex:boleta-hover', { detail: buy }));
  const send = (buy: boolean) => window.dispatchEvent(new CustomEvent('apex:quick-trade', { detail: { buy, symbol } }));
  const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(quote.digits));
  const spread = quote.bid !== null && quote.ask !== null ? Math.round((quote.ask - quote.bid) * 10 ** quote.digits) : null;
  const hint = quote.oneClick ? ' (1 clique: envia na hora, com o risco/stop/alvo da boleta)' : ' (pede confirmação na boleta)';
  return (
    <div className={`qt-pill ${quote.ready ? '' : 'off'}`} onPointerDown={(event) => event.stopPropagation()} role="group" aria-label="Compra e venda rápida">
      <button className="qt-sell" onMouseEnter={() => hover(false)} onMouseLeave={() => hover(null)} onClick={() => send(false)} title={`Vender ${symbol}${hint}`}><small>VENDER</small>{fmt(quote.bid)}</button>
      <span className="qt-spread" title="Spread (pontos)">{spread ?? '—'}</span>
      <button className="qt-buy" onMouseEnter={() => hover(true)} onMouseLeave={() => hover(null)} onClick={() => send(true)} title={`Comprar ${symbol}${hint}`}><small>COMPRAR</small>{fmt(quote.ask)}</button>
    </div>
  );
}

export default memo(QuickTradePill);

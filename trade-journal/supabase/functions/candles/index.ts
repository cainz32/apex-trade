// Ponte de cotações do Trade Journal: o navegador não pode ler o Yahoo direto (CORS); esta função lê por ele.
// Só aceita o endereço de gráficos do Yahoo, nada mais.
const ALLOW = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url).searchParams.get('url') ?? '';
  if (!url.startsWith(ALLOW) || url.length > 600) return new Response(JSON.stringify({ error: 'endereço não permitido' }), { status: 400, headers: { ...CORS, 'Content-Type': 'application/json' } });
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (TradeJournal)' }, signal: AbortSignal.timeout(12000) });
    return new Response(await r.text(), { status: r.status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
  } catch {
    return new Response(JSON.stringify({ error: 'cotações indisponíveis' }), { status: 502, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
});

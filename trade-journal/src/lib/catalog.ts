/** Catálogo pronto: ativos de todos os mercados e empresas (mesas Forex/Futuros, corretoras).
 *  Você pode adicionar os seus em Configurações › Ativos e em Contas e empresas. */
export type Market = 'Forex' | 'Metais' | 'Energia' | 'Índices' | 'Futuros' | 'Cripto' | 'Ações' | 'Agrícolas' | 'Outros';
export interface AssetDef { symbol: string; name: string; market: Market; /** Futuros: US$ por ponto de 1 contrato */ pointValue?: number }

const fx = (pairs: string, name = ''): AssetDef[] => pairs.split(' ').map((p) => ({ symbol: p, name: name || `${p.slice(0, 3)}/${p.slice(3)}`, market: 'Forex' as Market }));

export const ASSETS: AssetDef[] = [
  ...fx('EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD'),
  ...fx('EURGBP EURJPY EURCHF EURAUD EURCAD EURNZD GBPJPY GBPCHF GBPAUD GBPCAD GBPNZD AUDJPY AUDCHF AUDCAD AUDNZD CADJPY CADCHF CHFJPY NZDJPY NZDCHF NZDCAD'),
  ...fx('USDMXN USDZAR USDTRY USDSEK USDNOK USDDKK USDPLN USDHUF USDCZK USDSGD USDHKD USDCNH USDBRL EURTRY EURPLN EURNOK EURSEK EURHUF'),
  { symbol: 'XAUUSD', name: 'Ouro', market: 'Metais' }, { symbol: 'XAGUSD', name: 'Prata', market: 'Metais' },
  { symbol: 'XPTUSD', name: 'Platina', market: 'Metais' }, { symbol: 'XPDUSD', name: 'Paládio', market: 'Metais' },
  { symbol: 'XAUEUR', name: 'Ouro em euro', market: 'Metais' }, { symbol: 'COPPER', name: 'Cobre', market: 'Metais' },
  { symbol: 'USOIL', name: 'Petróleo WTI', market: 'Energia' }, { symbol: 'UKOIL', name: 'Petróleo Brent', market: 'Energia' },
  { symbol: 'NATGAS', name: 'Gás natural', market: 'Energia' },
  { symbol: 'US30', name: 'Dow Jones 30', market: 'Índices' }, { symbol: 'US100', name: 'Nasdaq 100', market: 'Índices' },
  { symbol: 'US500', name: 'S&P 500', market: 'Índices' }, { symbol: 'US2000', name: 'Russell 2000', market: 'Índices' },
  { symbol: 'GER40', name: 'DAX 40 (Alemanha)', market: 'Índices' }, { symbol: 'UK100', name: 'FTSE 100 (Reino Unido)', market: 'Índices' },
  { symbol: 'FRA40', name: 'CAC 40 (França)', market: 'Índices' }, { symbol: 'EU50', name: 'Euro Stoxx 50', market: 'Índices' },
  { symbol: 'ESP35', name: 'IBEX 35 (Espanha)', market: 'Índices' }, { symbol: 'JP225', name: 'Nikkei 225 (Japão)', market: 'Índices' },
  { symbol: 'HK50', name: 'Hang Seng (Hong Kong)', market: 'Índices' }, { symbol: 'AUS200', name: 'ASX 200 (Austrália)', market: 'Índices' },
  { symbol: 'CN50', name: 'China A50', market: 'Índices' }, { symbol: 'DXY', name: 'Índice do dólar', market: 'Índices' },
  { symbol: 'VIX', name: 'Volatilidade S&P', market: 'Índices' }, { symbol: 'IBOV', name: 'Ibovespa', market: 'Índices' },
  { symbol: 'ES', name: 'E-mini S&P 500', market: 'Futuros', pointValue: 50 }, { symbol: 'MES', name: 'Micro E-mini S&P 500', market: 'Futuros', pointValue: 5 },
  { symbol: 'NQ', name: 'E-mini Nasdaq 100', market: 'Futuros', pointValue: 20 }, { symbol: 'MNQ', name: 'Micro E-mini Nasdaq 100', market: 'Futuros', pointValue: 2 },
  { symbol: 'YM', name: 'E-mini Dow', market: 'Futuros', pointValue: 5 }, { symbol: 'MYM', name: 'Micro E-mini Dow', market: 'Futuros', pointValue: 0.5 },
  { symbol: 'RTY', name: 'E-mini Russell 2000', market: 'Futuros', pointValue: 50 }, { symbol: 'M2K', name: 'Micro Russell 2000', market: 'Futuros', pointValue: 5 },
  { symbol: 'GC', name: 'Ouro (COMEX)', market: 'Futuros', pointValue: 100 }, { symbol: 'MGC', name: 'Micro Ouro', market: 'Futuros', pointValue: 10 },
  { symbol: 'SI', name: 'Prata (COMEX)', market: 'Futuros', pointValue: 5000 }, { symbol: 'SIL', name: 'Micro Prata', market: 'Futuros', pointValue: 1000 },
  { symbol: 'HG', name: 'Cobre (COMEX)', market: 'Futuros', pointValue: 25000 },
  { symbol: 'CL', name: 'Petróleo WTI (NYMEX)', market: 'Futuros', pointValue: 1000 }, { symbol: 'MCL', name: 'Micro Petróleo WTI', market: 'Futuros', pointValue: 100 },
  { symbol: 'NG', name: 'Gás natural (NYMEX)', market: 'Futuros', pointValue: 10000 }, { symbol: 'RB', name: 'Gasolina', market: 'Futuros', pointValue: 42000 },
  { symbol: '6E', name: 'Euro FX', market: 'Futuros', pointValue: 125000 }, { symbol: 'M6E', name: 'Micro Euro', market: 'Futuros', pointValue: 12500 },
  { symbol: '6B', name: 'Libra', market: 'Futuros', pointValue: 62500 }, { symbol: '6J', name: 'Iene', market: 'Futuros', pointValue: 12500000 },
  { symbol: '6A', name: 'Dólar australiano', market: 'Futuros', pointValue: 100000 }, { symbol: '6C', name: 'Dólar canadense', market: 'Futuros', pointValue: 100000 },
  { symbol: 'ZB', name: 'T-Bond 30 anos', market: 'Futuros', pointValue: 1000 }, { symbol: 'ZN', name: 'T-Note 10 anos', market: 'Futuros', pointValue: 1000 },
  { symbol: 'FDAX', name: 'DAX (Eurex)', market: 'Futuros', pointValue: 25 }, { symbol: 'FDXM', name: 'Mini DAX', market: 'Futuros', pointValue: 5 },
  { symbol: 'WIN', name: 'Mini Índice (B3)', market: 'Futuros', pointValue: 0.2 }, { symbol: 'WDO', name: 'Mini Dólar (B3)', market: 'Futuros', pointValue: 10 },
  { symbol: 'IND', name: 'Índice cheio (B3)', market: 'Futuros', pointValue: 1 }, { symbol: 'DOL', name: 'Dólar cheio (B3)', market: 'Futuros', pointValue: 50 },
  { symbol: 'BTC', name: 'Bitcoin (CME)', market: 'Futuros', pointValue: 5 }, { symbol: 'MBT', name: 'Micro Bitcoin', market: 'Futuros', pointValue: 0.1 },
  { symbol: 'ZC', name: 'Milho', market: 'Agrícolas', pointValue: 50 }, { symbol: 'ZS', name: 'Soja', market: 'Agrícolas', pointValue: 50 },
  { symbol: 'ZW', name: 'Trigo', market: 'Agrícolas', pointValue: 50 }, { symbol: 'KC', name: 'Café', market: 'Agrícolas', pointValue: 375 },
  { symbol: 'SB', name: 'Açúcar', market: 'Agrícolas', pointValue: 1120 }, { symbol: 'CC', name: 'Cacau', market: 'Agrícolas', pointValue: 10 },
  { symbol: 'BTCUSD', name: 'Bitcoin', market: 'Cripto' }, { symbol: 'ETHUSD', name: 'Ethereum', market: 'Cripto' },
  { symbol: 'SOLUSD', name: 'Solana', market: 'Cripto' }, { symbol: 'XRPUSD', name: 'XRP', market: 'Cripto' },
  { symbol: 'BNBUSD', name: 'BNB', market: 'Cripto' }, { symbol: 'ADAUSD', name: 'Cardano', market: 'Cripto' },
  { symbol: 'DOGEUSD', name: 'Dogecoin', market: 'Cripto' }, { symbol: 'LTCUSD', name: 'Litecoin', market: 'Cripto' },
  { symbol: 'AVAXUSD', name: 'Avalanche', market: 'Cripto' }, { symbol: 'LINKUSD', name: 'Chainlink', market: 'Cripto' },
  { symbol: 'DOTUSD', name: 'Polkadot', market: 'Cripto' }, { symbol: 'MATICUSD', name: 'Polygon', market: 'Cripto' },
  ...'AAPL:Apple MSFT:Microsoft NVDA:Nvidia AMZN:Amazon GOOGL:Alphabet META:Meta TSLA:Tesla AMD:AMD NFLX:Netflix SPY:ETF S&P 500 QQQ:ETF Nasdaq 100 PETR4:Petrobras VALE3:Vale ITUB4:Itaú BBDC4:Bradesco BBAS3:Banco do Brasil'
    .split(/ (?=[A-Z0-9]+:)/).map((x) => { const [s, n] = x.split(':'); return { symbol: s, name: n, market: 'Ações' as Market }; }),
];

export const MARKETS: Market[] = ['Forex', 'Metais', 'Energia', 'Índices', 'Futuros', 'Agrícolas', 'Cripto', 'Ações', 'Outros'];

export type FirmType = 'Mesa Forex' | 'Mesa Futuros' | 'Corretora' | 'Cripto' | 'Banco/Investimentos';
export interface FirmDef { name: string; type: FirmType; platforms: string[]; site?: string }

export const FIRMS: FirmDef[] = [
  { name: 'FTMO', type: 'Mesa Forex', platforms: ['MT5', 'cTrader', 'DXtrade'], site: 'https://ftmo.com' },
  { name: 'Funded Hive', type: 'Mesa Forex', platforms: ['cTrader'] },
  { name: 'Goat Funded Trader', type: 'Mesa Forex', platforms: ['MT5', 'Match-Trader'] },
  { name: 'Alpha Capital Group', type: 'Mesa Forex', platforms: ['MT5', 'cTrader'] },
  { name: 'The5ers', type: 'Mesa Forex', platforms: ['MT5'] },
  { name: 'FundedNext', type: 'Mesa Forex', platforms: ['MT5', 'cTrader', 'Match-Trader'] },
  { name: 'E8 Markets', type: 'Mesa Forex', platforms: ['MT5', 'Match-Trader'] },
  { name: 'Funding Pips', type: 'Mesa Forex', platforms: ['MT5', 'Match-Trader'] },
  { name: 'Blue Guardian', type: 'Mesa Forex', platforms: ['MT5', 'Match-Trader'] },
  { name: 'Maven Trading', type: 'Mesa Forex', platforms: ['MT5', 'Match-Trader'] },
  { name: 'FXIFY', type: 'Mesa Forex', platforms: ['MT5', 'DXtrade'] },
  { name: 'Instant Funding', type: 'Mesa Forex', platforms: ['MT5', 'Match-Trader'] },
  { name: 'Audacity Capital', type: 'Mesa Forex', platforms: ['MT5'] },
  { name: 'QT Funded', type: 'Mesa Forex', platforms: ['MT5'] },
  { name: 'Five Percent Online', type: 'Mesa Forex', platforms: ['MT5'] },
  { name: 'Top One Trader', type: 'Mesa Forex', platforms: ['MT5', 'Match-Trader'] },
  { name: 'Apex Trader Funding', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate', 'WealthCharts'] },
  { name: 'Topstep', type: 'Mesa Futuros', platforms: ['TopstepX', 'Tradovate', 'NinjaTrader'] },
  { name: 'Take Profit Trader', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate'] },
  { name: 'My Funded Futures', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate'] },
  { name: 'Tradeify', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate'] },
  { name: 'Lucid Trading', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate'] },
  { name: 'Alpha Futures', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate'] },
  { name: 'Earn2Trade', type: 'Mesa Futuros', platforms: ['Rithmic', 'NinjaTrader'] },
  { name: 'Bulenox', type: 'Mesa Futuros', platforms: ['Rithmic'] },
  { name: 'Elite Trader Funding', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate'] },
  { name: 'FundedNext Futures', type: 'Mesa Futuros', platforms: ['Rithmic', 'Tradovate'] },
  { name: 'Pepperstone', type: 'Corretora', platforms: ['MT5', 'cTrader', 'TradingView'] },
  { name: 'OANDA', type: 'Corretora', platforms: ['MT5', 'TradingView'] },
  { name: 'IC Markets', type: 'Corretora', platforms: ['MT5', 'cTrader'] },
  { name: 'Exness', type: 'Corretora', platforms: ['MT5'] },
  { name: 'XM', type: 'Corretora', platforms: ['MT5'] },
  { name: 'FP Markets', type: 'Corretora', platforms: ['MT5', 'cTrader'] },
  { name: 'Vantage', type: 'Corretora', platforms: ['MT5'] },
  { name: 'ACG Markets', type: 'Corretora', platforms: ['MT5'] },
  { name: 'Interactive Brokers', type: 'Corretora', platforms: ['TWS'] },
  { name: 'XP Investimentos', type: 'Corretora', platforms: ['Profit', 'MT5'] },
  { name: 'Clear', type: 'Corretora', platforms: ['Profit', 'MT5'] },
  { name: 'BTG Pactual', type: 'Corretora', platforms: ['Profit'] },
  { name: 'Binance', type: 'Cripto', platforms: ['Binance'] },
  { name: 'Bybit', type: 'Cripto', platforms: ['Bybit'] },
];

export const PLATFORMS = ['MT5', 'MT4', 'cTrader', 'Match-Trader', 'DXtrade', 'TradingView', 'Rithmic', 'Tradovate', 'NinjaTrader', 'TopstepX', 'Profit', 'Outra'];
export const MISTAKES = ['Entrou cedo', 'Entrou tarde', 'Sem stop', 'Moveu o stop', 'Saiu cedo', 'Segurou perda', 'Vingança', 'Risco alto', 'Fora do plano', 'Operou notícia', 'FOMO', 'Overtrading'];
export const EMOTIONS = ['Calmo', 'Confiante', 'Ansioso', 'Com medo', 'Eufórico', 'Irritado', 'Cansado'];
export const SESSIONS = ['Ásia', 'Londres', 'Nova York'] as const;

export const marketOf = (symbol: string, custom: AssetDef[] = []): Market => {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hit = [...custom, ...ASSETS].find((a) => a.symbol.replace(/[^A-Z0-9]/g, '') === s) ?? [...ASSETS].find((a) => s.startsWith(a.symbol.replace(/[^A-Z0-9]/g, '')) && a.symbol.length >= 3);
  return hit?.market ?? 'Outros';
};

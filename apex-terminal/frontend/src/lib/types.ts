export type Timeframe =
  | 'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6' | 'M10' | 'M12' | 'M15' | 'M20' | 'M30'
  | 'H1' | 'H2' | 'H3' | 'H4' | 'H6' | 'H8' | 'H12' | 'D1' | 'W1' | 'MN1';
export type DrawingTool =
  | 'cursor'
  | 'horizontal'
  | 'vertical'
  | 'trendline'
  | 'ray'
  | 'rectangle'
  | 'fibonacci'
  | 'brush'
  | 'longPosition'
  | 'shortPosition';

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface DrawingPoint {
  time: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  kind: Exclude<DrawingTool, 'cursor'>;
  points: DrawingPoint[];
  color: string;
}

export interface Mt5Status {
  connected: boolean;
  terminal?: string | null;
  company?: string | null;
  server?: string | null;
  account_currency?: string | null;
  masked_login?: string | null;
  trade_mode?: 'DEMO' | 'CONTEST' | 'REAL' | 'UNKNOWN';
  /** Botão Algo Trading do MT5 (desligado = a BoletaRisco não executa). */
  algo_trading?: boolean;
  /** Vários MT5: qual está em uso (id da lista do Apex). */
  terminal_id?: string | null;
  message?: string;
}

export interface Mt5Account {
  login_masked: string;
  server: string;
  currency: string;
  balance: number;
  equity: number;
  margin: number;
  margin_free: number;
  profit: number;
  leverage: number;
  trade_mode: 'DEMO' | 'CONTEST' | 'REAL' | 'UNKNOWN';
}

export interface TradingCapabilities {
  connected: boolean;
  account_is_demo: boolean;
  enabled: boolean;
  trade_mode: 'DEMO' | 'CONTEST' | 'REAL' | 'UNKNOWN';
  server?: string | null;
  company?: string | null;
  login_masked?: string | null;
  balance?: number | null;
  equity?: number | null;
  currency?: string | null;
  reason?: string | null;
}

export interface Mt5Position {
  ticket: number;
  symbol: string;
  type: string;
  volume: number;
  price_open: number;
  price_current: number;
  profit: number;
  sl: number;
  tp: number;
}

export interface Mt5Order {
  ticket: number;
  symbol: string;
  type: number;
  volume_current: number;
  price_open: number;
  sl: number;
  tp: number;
  comment: string;
}

export type Mt5OrderType = 'BUY_MARKET' | 'SELL_MARKET' | 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP';

export interface Mt5OrderResult {
  ok: boolean;
  order?: number;
  deal?: number;
  retcode?: number;
  comment?: string;
  price?: number;
  volume?: number;
  message: string;
}


/** Estado publicado pela EA BoletaRisco (ApexBridge.mqh), lido pelo conector Python. */
export interface BoletaState {
  alive: boolean;
  accepting: boolean;
  age_seconds: number | null;
  ea_version?: string;
  login?: string;
  server?: string;
  currency?: string;
  trade_mode?: 'DEMO' | 'CONTEST' | 'REAL' | 'UNKNOWN';
  symbol?: string;
  digits?: string;
  gate_reason?: string;
  block_reason?: string;
  copy_role?: 'OFF' | 'LEADER' | 'FOLLOWER';
  risk_unit?: 'USD' | 'PCT';
  field_risk?: string;
  field_target?: string;
  field_stop?: string;
  field_entry?: string;
  preview_ok?: string;
  preview_why?: string;
  preview_volume?: string;
  preview_loss?: string;
  preview_reward?: string;
  preview_tp?: string;
  preview_margin?: string;
  daily_tracked?: string;
  daily_locked?: string;
  daily_error?: string;
  daily_result?: string;
  daily_message?: string;
  pause_minutes_left?: string;
  news_blocked?: string;
  close_window?: string;
  spread_points?: string;
  max_spread_points?: string;
  partial_percent?: string;
  open_positions?: string;
  open_orders?: string;
  open_result?: string;
  balance?: string;
  equity?: string;
  last_status?: string;
  last_status_error?: string;
}

export interface BridgeStatus {
  available: boolean;
  message?: string;
  login?: number;
  eas: { symbol: string; alive: boolean; accepting: boolean }[];
  symbol_state: BoletaState | null;
  broker_symbol?: string | null;
  can_execute?: boolean;
  reason?: string | null;
}

export type BridgeOrderType = 'BUY' | 'SELL' | 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP';
export type BridgeAction = 'CLOSE' | 'CANCEL' | 'BE' | 'PARTIAL';

export interface BridgeResult {
  ok: boolean;
  id: string;
  action: string;
  message: string;
  ticket: number;
  volume?: string | null;
  entry?: string | null;
  sl?: string | null;
  tp?: string | null;
  loss?: string | null;
}

/** Operação fechada (entradas + saídas da mesma posição no MT5). Horários = servidor da corretora. */
export interface HistoryTrade {
  position: number;
  symbol: string;
  type: 'BUY' | 'SELL';
  volume: number;
  open_time: number;
  open_price: number;
  close_time: number;
  close_price: number;
  closed_volume: number;
  closed: boolean;
  profit: number;
  commission: number;
  swap: number;
  fee: number;
  net: number;
  magic: number;
  comment: string;
  /** Stop/alvo iniciais (ordem de entrada) e resultado em R; null sem stop. */
  sl_initial?: number | null;
  tp_initial?: number | null;
  risk_money?: number | null;
  r_multiple?: number | null;
  planned_rr?: number | null;
}

#property strict
#property version "2.15"
#property description "Boleta manual com dimensionamento por risco. Sem sinais automaticos. Ponte opcional com o Apex Terminal."
#include <Trade/Trade.mqh>

enum ENUM_COPY_ROLE { COPY_OFF, COPY_LEADER, COPY_FOLLOWER };
input ENUM_COPY_ROLE InpCopyRole=COPY_OFF; // DESLIGADO, LIDER ou SEGUIDOR (copy local; contas em USD)
input string InpCopyGroup="GRUPO01";
input long InpCopyLeaderLogin=0; // seguidora: login exato da lider
input string InpCopyLeaderServer=""; // seguidora: servidor exato da lider
input ulong InpCopyMagic=17102027; // reservado ao copiador; diferente do Magic da boleta
input double InpCopyRiskUSD=25; // risco por nova operacao na SEGUIDORA
input string InpCopySymbolMap=""; // origem=destino;origem2=destino2. Sem adivinhacao de contratos
input int InpCopyMaxAgeSeconds=10;
input int InpCopyMaxEntryDeviationPoints=100; // tolerancia de preco para novas entradas a mercado
input double InpCopyMaxEntryDeviationStopPct=25; // ou ate X% da distancia ao stop (indices); vale o maior
input bool InpApexBridge=false; // APEX: aceitar pedidos do Apex Terminal neste PC (mesmas regras dos botoes)
input bool InpApexDemoOnly=false; // APEX: true = so executa em DEMO (exceto logins liberados abaixo). false = aceita DEMO, REAL e mesas
input string InpApexAllowedLogins=""; // APEX: logins liberados fora de DEMO, ex.: conta da mesa. Separe por virgula
input int InpApexMaxAgeSeconds=10; // APEX: pedido mais antigo que isso e descartado sem executar
input int InpMaxSpreadPoints=0; // 0: sem filtro. Bloqueia novas entradas (boleta e copy) com spread acima deste valor
input double InpCommissionPerLotUSD=0; // comissao total (ida+volta) por lote; entra no calculo do risco. 0: ignora
input int InpMaxTradesPerDay=0; // 0: sem limite. Entradas por dia (dia da trava diaria) na boleta
input int InpMaxOpenPositions=0; // 0: sem limite. Posicoes + pendentes abertas no escopo
input int InpPauseMinutes=0; // 0: sem pausa. Bloqueia novas entradas apos stops seguidos
input int InpPauseAfterStops=1; // quantos stops seguidos disparam a pausa
input double InpAutoBEMultipleR=0; // 0: desligado. 1.0 move o stop para a entrada ao atingir 1R
input double InpPartialClosePercent=50; // botao PARCIAL: % do volume de cada posicao
input double InpMaxRiskPercent=5; // teto do campo de risco no modo %. 0: sem teto
input bool InpRiskPercentMode=false; // modo inicial do campo de risco: false US$, true % do saldo
input string InpCloseAllTime=""; // HH:MM no horario do SERVIDOR. Vazio: desligado. Cancela pendentes e fecha posicoes do escopo
input int InpNewsBlockMinutes=0; // 0: desligado. Bloqueia novas entradas N min antes/depois de noticia (calendario do MT5)
input int InpNewsMinImportance=3; // 3: so alta; 2: moderada e alta
input string InpNewsCurrencies=""; // ex.: USD,EUR. Vazio: moedas base e de lucro do ativo
input bool InpAlertPopup=true; // alertas: janela do MT5
input bool InpAlertSound=true; // alertas: som
input bool InpAlertPush=false; // alertas: celular (exige MetaQuotes ID em Ferramentas > Opcoes > Notificacoes)
input bool InpHotkeys=false; // Shift+B compra e Shift+S vende a mercado; aperte duas vezes para confirmar
input bool InpJournalCSV=true; // diario CSV (planejado x executado) em Common\Files

enum ENUM_BOLETA_SCOPE { SCOPE_MAGIC, SCOPE_SYMBOL, SCOPE_ACCOUNT };
input ulong InpMagic=17102026;
input ENUM_BOLETA_SCOPE InpScope=SCOPE_MAGIC;
input uint InpDeviationPoints=10;
input int InpBEOffsetPoints=0;
input double InpFreeMarginReservePercent=10.0;
input double InpDailyProfitUSD=0; // 0: sem meta configurada; adota a trava ja salva da conta
input double InpDailyLossUSD=0;   // valor positivo; 0: sem stop configurado
input bool InpDailyAutoSession=true; // identifica a abertura pelas sessoes do ativo
input int InpDailyResetHour=0;    // horario do servidor, ajustar para a abertura desejada
input int InpDailyResetMinute=0;
input bool InpDailyWeekdaysOnly=false;
input bool InpDailyFlattenAccount=true;
input bool InpChartTradeLines=true; // entrada, alvo, stop e resultado no grafico
input bool InpShowRiskZones=true; // visual original com faixas verde e vermelha
input bool InpReserveRightMargin=true; // reserva espaco a direita para as etiquetas nao cobrirem as velas. false: preserva o enquadramento
input double InpInitialRiskUSD=50;
input double InpInitialTargetUSD=100;
input double InpInitialStopPrice=0; // util no testador visual; 0: marcar pelo botao
input double InpInitialEntryPrice=0;

CTrade trade;
string prefix="BoletaRisco_";
bool busy=false;
bool panel_collapsed=false;
bool panel_copy_tab=false;
bool panel_rules_tab=false;
bool risk_percent=false;
datetime pause_until=0;
int stop_streak=0;
int trades_cache=0;
ulong trades_cache_tick=0;
ulong abe_ticket[];
ulong abe_at[];
int close_all_minutes=-1;
ulong close_all_tick=0,close_all_started=0;
bool close_all_alerted=false,close_all_warned=false;
ulong news_tick=0;
bool news_blocked=false,news_unavailable=false;
datetime news_time=0;
string news_name="";
string alert_last="";
ulong alert_last_tick=0;
bool prev_daily_locked=false,prev_copy_problem=false;
bool copy_source_problem=false;
ulong copy_problem_since=0;
bool journal_error_logged=false;
const int PANEL_H=469;
string panel_keys[];
string armed="";
ulong armed_until=0;
string daily_prefix="",daily_message="Trava diaria: nao configurada";
string daily_session_symbol="";
string daily_clock_hint="";
bool daily_locked=false,daily_error=false;
double daily_result=0;
ulong daily_last_close=0;
string graph_seen[];
int graph_label_y[];
string graph_edit_names[];
double graph_edit_prices[];
int graph_edit_badge_y[];
bool graph_visible=true,chart_old_trade_levels=true;
ulong last_daily_scan=0;
double tester_stop_snapshot=0;
bool tester_poll_logged=false;
bool chart_mouse_down=false,chart_layout_saved=false;
bool chart_old_shift=false,chart_old_mouse_move=false;
double chart_old_shift_size=0;

string DailyKey(string item) { return daily_prefix+item; }
uint StableHash(string value)
{
   uint hash=2166136261;
   for(int i=0;i<StringLen(value);i++) hash=(hash^(uint)StringGetCharacter(value,i))*16777619;
   return hash;
}
double DailyGet(string item) { return GlobalVariableGet(DailyKey(item)); }
bool DailyPut(string item,double value)
{
   return GlobalVariableSet(DailyKey(item),value)!=0;
}
void DailyAccountKey()
{
   string updated=StringFormat("BRD_%u_%I64d_",StableHash(AccountInfoString(ACCOUNT_SERVER)),AccountInfoInteger(ACCOUNT_LOGIN));
   if(updated!=daily_prefix) daily_session_symbol="";
   daily_prefix=updated;
}
bool SessionOpening(string symbol,datetime date,datetime &opening)
{
   MqlDateTime d; TimeToStruct(date,d);
   ENUM_DAY_OF_WEEK weekday=(ENUM_DAY_OF_WEEK)d.day_of_week;
   d.hour=0; d.min=0; d.sec=0;
   datetime midnight=StructToTime(d);
   int earliest=86400;
   for(uint index=0;index<32;index++)
   {
      datetime from,to;
      if(!SymbolInfoSessionTrade(symbol,weekday,index,from,to)) break;
      MqlDateTime f; TimeToStruct(from,f);
      int seconds=f.hour*3600+f.min*60+f.sec;
      if(seconds<earliest) earliest=seconds;
   }
   if(earliest==86400) return false;
   opening=midnight+earliest;
   return true;
}
bool DailyClock(bool stored,datetime now,datetime &period,datetime &next)
{
   bool automatic=stored?(DailyGet("auto")>0):InpDailyAutoSession;
   if(!automatic)
   {
      int hour=stored?(int)DailyGet("hour"):InpDailyResetHour;
      int minute=stored?(int)DailyGet("minute"):InpDailyResetMinute;
      bool weekdays=stored?(DailyGet("weekdays")>0):InpDailyWeekdaysOnly;
      period=DailyPeriod(now,hour,minute,weekdays);
      next=period+86400;
      MqlDateTime d; TimeToStruct(next,d);
      while(weekdays && (d.day_of_week==0 || d.day_of_week==6))
      { next+=86400; TimeToStruct(next,d); }
      return true;
   }
   uint reference=stored?(uint)DailyGet("symbol"):StableHash(_Symbol);
   if(daily_session_symbol=="" || StableHash(daily_session_symbol)!=reference)
   {
      daily_session_symbol="";
      if(StableHash(_Symbol)==reference) daily_session_symbol=_Symbol;
      else
         for(int i=0;i<SymbolsTotal(false);i++)
         {
            string candidate=SymbolName(i,false);
            if(StableHash(candidate)==reference) { daily_session_symbol=candidate; break; }
         }
   }
   if(daily_session_symbol=="" || !SymbolSelect(daily_session_symbol,true)) return false;
   period=0; next=0;
   for(int offset=-8;offset<=8;offset++)
   {
      datetime opening;
      if(!SessionOpening(daily_session_symbol,now+offset*86400,opening)) continue;
      if(opening<=now && opening>period) period=opening;
      if(opening>now && (next==0 || opening<next)) next=opening;
   }
   return period>0 && next>now;
}
datetime DailyPeriod(datetime now,int hour,int minute,bool weekdays)
{
   MqlDateTime d; TimeToStruct(now,d);
   d.hour=hour; d.min=minute; d.sec=0;
   datetime start=StructToTime(d);
   if(now<start) start-=86400;
   if(weekdays)
   {
      TimeToStruct(start,d);
      while(d.day_of_week==0 || d.day_of_week==6)
      { start-=86400; TimeToStruct(start,d); }
   }
   return start;
}
bool DailyHistory(datetime start,datetime now,double &result)
{
   if(!HistorySelect(start,now)) return false;
   result=0;
   for(int i=0;i<PositionsTotal();i++)
   {
      if(PositionGetTicket(i)==0) return false;
      result+=PositionGetDouble(POSITION_PROFIT)+PositionGetDouble(POSITION_SWAP);
   }
   for(int i=0;i<HistoryDealsTotal();i++)
   {
      ulong ticket=HistoryDealGetTicket(i);
      if(ticket==0) return false;
      ENUM_DEAL_TYPE kind=(ENUM_DEAL_TYPE)HistoryDealGetInteger(ticket,DEAL_TYPE);
      // Funding movements are not trading PnL. All other posted costs count.
      if(kind==DEAL_TYPE_BALANCE || kind==DEAL_TYPE_CREDIT ||
         kind==DEAL_TYPE_BONUS || kind==DEAL_TYPE_CORRECTION) continue;
      result+=HistoryDealGetDouble(ticket,DEAL_PROFIT)+HistoryDealGetDouble(ticket,DEAL_COMMISSION)+
              HistoryDealGetDouble(ticket,DEAL_SWAP)+HistoryDealGetDouble(ticket,DEAL_FEE);
   }
   return MathIsValidNumber(result);
}
void DailyFlatten()
{
   if(GetTickCount64()-daily_last_close<3000) return;
   daily_last_close=GetTickCount64();
   if((!MQLInfoInteger(MQL_TESTER) && !TerminalInfoInteger(TERMINAL_TRADE_ALLOWED)) || !MQLInfoInteger(MQL_TRADE_ALLOWED) ||
      !AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) || !AccountInfoInteger(ACCOUNT_TRADE_EXPERT)) return;
   // Account guard deliberately ignores the normal manual-button scope.
   for(int i=OrdersTotal()-1;i>=0;i--)
   {
      ulong ticket=OrderGetTicket(i);
      if(ticket>0 && !TradeResultOK(trade.OrderDelete(ticket)))
         PrintFormat("Trava diaria: cancelamento %I64u falhou: %s",ticket,trade.ResultRetcodeDescription());
   }
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0) continue;
      if(!trade.SetTypeFillingBySymbol(PositionGetString(POSITION_SYMBOL)))
         PrintFormat("Trava diaria: tipo de preenchimento indisponivel para %s; tentando fechar mesmo assim.",PositionGetString(POSITION_SYMBOL));
      if(!TradeResultOK(trade.PositionClose(ticket,InpDeviationPoints)))
         PrintFormat("Trava diaria: fechamento %I64u falhou: %s",ticket,trade.ResultRetcodeDescription());
   }
}
bool DailyGuard()
{
   DailyAccountKey();
   daily_error=false;
   bool exists=GlobalVariableCheck(DailyKey("day"));
   if(!exists && InpDailyProfitUSD==0 && InpDailyLossUSD==0)
   { daily_locked=false; daily_clock_hint="Defina InpDailyProfitUSD e InpDailyLossUSD nos parametros do EA.";
     daily_message="Trava diaria: configure meta e stop nos parametros"; return true; }
   if((!MQLInfoInteger(MQL_TESTER) && !TerminalInfoInteger(TERMINAL_CONNECTED)) || AccountInfoString(ACCOUNT_CURRENCY)!="USD")
   { daily_error=true; daily_message="Trava diaria: sem conexao ou conta fora de USD"; return false; }
   // Terminal-wide lease: chart instances share one persistent account state.
   string mutex=DailyKey("mutex");
   // GlobalVariableTemp returns false when the variable already exists.
   // Reuse it without resetting an active lease; another chart may create it concurrently.
   if(!GlobalVariableCheck(mutex) && !GlobalVariableTemp(mutex) && !GlobalVariableCheck(mutex))
   {
      int error=GetLastError();
      static int logged_storage_error=-1;
      if(error!=logged_storage_error)
      { PrintFormat("BoletaRisco: falha ao criar controle diario %s. Erro %d",mutex,error); logged_storage_error=error; }
      daily_error=true; daily_message=StringFormat("Trava diaria: erro de armazenamento (%d)",error); return false;
   }
   double old=GlobalVariableGet(mutex),lease=(double)TimeLocal()+30;
   if(old>(double)TimeLocal() || !GlobalVariableSetOnCondition(mutex,lease,old))
   { daily_error=true; daily_message="Trava diaria: sincronizando a conta"; return false; }
   datetime now=TimeCurrent();
   bool stored=GlobalVariableCheck(DailyKey("day"));
   int hour=stored?(int)DailyGet("hour"):InpDailyResetHour;
   int minute=stored?(int)DailyGet("minute"):InpDailyResetMinute;
   bool weekdays=stored?(DailyGet("weekdays")>0):InpDailyWeekdaysOnly;
   datetime period,next;
   if(!DailyClock(stored,now,period,next))
   {
      daily_error=true; daily_message="Trava diaria: sessoes indisponiveis; entradas bloqueadas";
      GlobalVariableSetOnCondition(mutex,0,lease); return false;
   }
   bool persist_ok=true;
   if(!stored || period>(datetime)DailyGet("day"))
   {
      // A failed liquidation remains locked across the boundary until flat.
      bool residual=stored && DailyGet("lock")>0 && DailyGet("flatten")>0 && (PositionsTotal()>0 || OrdersTotal()>0);
      if(stored && DailyGet("lock")>0 && DailyGet("auto")>0)
      {
         MqlTick reference_tick;
         if(!SymbolInfoTick(daily_session_symbol,reference_tick) || reference_tick.time<period) residual=true;
      }
      if(!residual)
      {
         double profit=InpDailyProfitUSD>0?InpDailyProfitUSD:(stored?DailyGet("profit"):0);
         double loss=InpDailyLossUSD>0?InpDailyLossUSD:(stored?DailyGet("loss"):0);
         persist_ok=DailyPut("profit",profit) && DailyPut("loss",loss) &&
                    DailyPut("hour",hour) && DailyPut("minute",minute) &&
                    DailyPut("weekdays",weekdays?1:0) &&
                    DailyPut("auto",stored?DailyGet("auto"):(InpDailyAutoSession?1:0)) &&
                    DailyPut("symbol",stored?DailyGet("symbol"):(double)StableHash(_Symbol)) &&
                    DailyPut("flatten",stored?DailyGet("flatten"):(InpDailyFlattenAccount?1:0));
         if(stored)
            persist_ok=persist_ok && DailyPut("day",(double)period) && DailyPut("lock",0);
         else
            persist_ok=persist_ok && DailyPut("lock",0) && DailyPut("day",(double)period);
         GlobalVariablesFlush();
      }
   }
   // Missing/corrupted snapshots fail closed instead of silently unlocking.
   string required[]={"day","profit","loss","hour","minute","weekdays","flatten","auto","symbol","lock"};
   for(int i=0;i<ArraySize(required);i++)
      if(!GlobalVariableCheck(DailyKey(required[i]))) persist_ok=false;
   if(!persist_ok || !DailyHistory((datetime)DailyGet("day"),now,daily_result))
   {
      daily_error=true; daily_message="Trava diaria: dados indisponiveis; entradas bloqueadas";
      GlobalVariableSetOnCondition(mutex,0,lease); return false;
   }
   double profit_limit=DailyGet("profit"),loss_limit=DailyGet("loss");
   // Limits may tighten during a period, but cannot be raised to bypass a lock.
   if(InpDailyProfitUSD>0 && (profit_limit==0 || InpDailyProfitUSD<profit_limit))
   { profit_limit=InpDailyProfitUSD; persist_ok=DailyPut("profit",profit_limit) && persist_ok; }
   if(InpDailyLossUSD>0 && (loss_limit==0 || InpDailyLossUSD<loss_limit))
   { loss_limit=InpDailyLossUSD; persist_ok=DailyPut("loss",loss_limit) && persist_ok; }
   int reason=(int)DailyGet("lock");
   if(reason==0)
   {
      if(profit_limit>0 && daily_result>=profit_limit) reason=1;
      else if(loss_limit>0 && daily_result<=-loss_limit) reason=2;
      if(reason>0) { persist_ok=DailyPut("lock",reason) && persist_ok; GlobalVariablesFlush(); }
   }
   daily_locked=reason>0;
   daily_error=!persist_ok;
   daily_message=daily_locked?(reason==1?"TRAVADA: meta diaria atingida":"TRAVADA: stop diario atingido"):
      StringFormat("Dia: $%.2f | Meta $%.2f | Stop $%.2f",daily_result,profit_limit,loss_limit);
   if(daily_locked) daily_message+=" | ate "+TimeToString(next,TIME_DATE|TIME_MINUTES);
   daily_clock_hint="Conta inteira | "+(DailyGet("auto")>0?"Sessao: "+daily_session_symbol:"Horario manual")+
                    " | Proxima abertura: "+TimeToString(next,TIME_DATE|TIME_MINUTES)+" (servidor).";
   // Keep persisted variables alive while the EA runs (MT5 expiration: 4 weeks).
   GlobalVariableSetOnCondition(mutex,0,lease);
   if(daily_locked && DailyGet("flatten")>0) DailyFlatten();
   return !daily_locked && !daily_error;
}

struct QuotePlan
{
   ENUM_ORDER_TYPE type;
   bool buy;
   double entry,sl,tp,volume,budget,loss,margin,reward;
};
QuotePlan graph_preview;
// Ponte Apex: ultimo resultado registrado pelo painel (ver ApexBridge.mqh)
string apex_status="";
bool apex_status_error=false;
ulong apex_ticket=0;
QuotePlan apex_plan;
bool apex_plan_valid=false;
// Pedido do Apex sem risco (lote fixo) e/ou sem alvo. Zera quando o painel e editado na mao.
double apex_fixed_lot=0;
bool apex_no_tp=false;
bool graph_preview_valid=false;
double graph_preview_sl_seen=0,graph_preview_tp_seen=0;
string graph_drag_object="";
double graph_drag_price=0;
ulong graph_drag_changed=0;

// Approved light palette: soft white + petrol. Chart SL/TP colors stay independent.
const color UI_BG=C'243,242,238';
const color UI_INK=C'31,41,55';
const color UI_MUTED=C'82,97,109';
const color UI_ACCENT=C'21,111,115';
const color UI_NEUTRAL=C'226,232,232';
const color UI_BORDER=C'182,196,198';
const color UI_BUY=C'17,133,76';
const color UI_SELL=C'196,51,67';
const color UI_PROFIT=C'22,112,68';
const color UI_ERROR=C'166,32,47';
const color UI_WARNING=C'130,84,0';
const color UI_STRIP=C'220,235,235';
color PanelInk(color ink)
{
   if(ink==clrLightSkyBlue) return UI_ACCENT;
   if(ink==clrGold) return UI_WARNING;
   if(ink==clrLightGreen) return UI_PROFIT;
   if(ink==clrSalmon) return UI_ERROR;
   if(ink==clrLightGray) return UI_MUTED;
   return UI_INK;
}
string Name(string key) { return prefix+key; }
// Fundo do GRAFICO claro? (cores MT5 sao BGR: byte baixo = vermelho). Faixas e linhas se adaptam.
bool ChartIsLight()
{
   color bg=(color)ChartGetInteger(0,CHART_COLOR_BACKGROUND);
   int r=(int)(bg&0xFF),g=(int)((bg>>8)&0xFF),b=(int)((bg>>16)&0xFF);
   return (r*299+g*587+b*114)/1000>=140;
}
string StateKey(string item) { return "BRP_"+item+"_"+(string)ChartID(); }
void StateSave(string item,double value)
{
   string k=StateKey(item);
   if(!GlobalVariableCheck(k)) GlobalVariableTemp(k); // temporaria: sobrevive a troca de timeframe, some ao fechar o terminal
   GlobalVariableSet(k,value);
}
void PanelRegister(string key)
{
   for(int i=0;i<ArraySize(panel_keys);i++) if(panel_keys[i]==key) return;
   int size=ArraySize(panel_keys); ArrayResize(panel_keys,size+1); panel_keys[size]=key;
}
void Label(string key,string caption,int x,int y,color ink=clrWhite,int size=9)
{
   PanelRegister(key);
   string n=Name(key);
   ObjectCreate(0,n,OBJ_LABEL,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_CORNER,CORNER_LEFT_UPPER);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,x);
   ObjectSetInteger(0,n,OBJPROP_YDISTANCE,y);
   ObjectSetInteger(0,n,OBJPROP_COLOR,PanelInk(ink));
   ObjectSetInteger(0,n,OBJPROP_FONTSIZE,size);
   ObjectSetString(0,n,OBJPROP_FONT,"Arial");
   ObjectSetString(0,n,OBJPROP_TEXT,caption);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false);
   ObjectSetInteger(0,n,OBJPROP_ZORDER,10);
}
void Button(string key,string caption,int x,int y,int w,color bg,int h=24)
{
   PanelRegister(key);
   string n=Name(key);
   ObjectCreate(0,n,OBJ_BUTTON,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,x);
   ObjectSetInteger(0,n,OBJPROP_YDISTANCE,y);
   ObjectSetInteger(0,n,OBJPROP_XSIZE,w);
   ObjectSetInteger(0,n,OBJPROP_YSIZE,h);
   bool entry=(bg==clrSeaGreen || bg==clrFireBrick);
   bool primary=(key=="copy_toggle");
   color fill=bg==clrSeaGreen?UI_BUY:(bg==clrFireBrick?UI_SELL:(primary?UI_ACCENT:UI_NEUTRAL));
   if(key=="markstop") fill=clrWhite;
   ObjectSetInteger(0,n,OBJPROP_BGCOLOR,fill);
   ObjectSetInteger(0,n,OBJPROP_BORDER_COLOR,key=="markstop"?UI_ACCENT:UI_BORDER);
   ObjectSetInteger(0,n,OBJPROP_COLOR,(entry || primary)?clrWhite:(key=="markstop"?UI_ACCENT:UI_INK));
   ObjectSetInteger(0,n,OBJPROP_FONTSIZE,9);
   ObjectSetString(0,n,OBJPROP_TEXT,caption);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false);
   ObjectSetInteger(0,n,OBJPROP_BACK,false);
   ObjectSetInteger(0,n,OBJPROP_ZORDER,100);
   ObjectSetInteger(0,n,OBJPROP_STATE,false);
}
void Edit(string key,string value,int y,int x=174,int width=142)
{
   PanelRegister(key);
   string n=Name(key);
   ObjectCreate(0,n,OBJ_EDIT,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,x);
   ObjectSetInteger(0,n,OBJPROP_YDISTANCE,y);
   ObjectSetInteger(0,n,OBJPROP_XSIZE,width);
   ObjectSetInteger(0,n,OBJPROP_YSIZE,24);
   ObjectSetInteger(0,n,OBJPROP_BGCOLOR,clrWhite);
   ObjectSetInteger(0,n,OBJPROP_COLOR,UI_INK);
   ObjectSetInteger(0,n,OBJPROP_BORDER_COLOR,UI_BORDER);
   ObjectSetInteger(0,n,OBJPROP_FONTSIZE,10);
   ObjectSetInteger(0,n,OBJPROP_READONLY,false);
   ObjectSetInteger(0,n,OBJPROP_BACK,false);
   ObjectSetInteger(0,n,OBJPROP_ZORDER,100);
   ObjectSetString(0,n,OBJPROP_TEXT,value);
}
void Box(string key,int x,int y,int w,int h)
{
   PanelRegister(key);
   string n=Name(key);
   ObjectCreate(0,n,OBJ_RECTANGLE_LABEL,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_CORNER,CORNER_LEFT_UPPER);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,x);
   ObjectSetInteger(0,n,OBJPROP_YDISTANCE,y);
   ObjectSetInteger(0,n,OBJPROP_XSIZE,w);
   ObjectSetInteger(0,n,OBJPROP_YSIZE,h);
   ObjectSetInteger(0,n,OBJPROP_BGCOLOR,UI_STRIP);
   ObjectSetInteger(0,n,OBJPROP_COLOR,UI_BORDER);
   ObjectSetInteger(0,n,OBJPROP_BORDER_TYPE,BORDER_FLAT);
   ObjectSetInteger(0,n,OBJPROP_BACK,false);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false);
   ObjectSetInteger(0,n,OBJPROP_ZORDER,1);
}
string Signed2(double value)
{
   if(MathAbs(value)<0.005) return "0.00";
   return (value>0?"+":"-")+DoubleToString(MathAbs(value),2);
}
void SetText(string key,string value) { ObjectSetString(0,Name(key),OBJPROP_TEXT,value); }
// Hide controls without deleting them: typed risk/target/entry values survive collapse.
// Chart drawings and broker orders are independent of panel visibility.
void TogglePanel()
{
   panel_collapsed=!panel_collapsed;
   armed=""; armed_until=0;
   for(int i=0;i<ArraySize(panel_keys);i++)
   {
      string key=panel_keys[i];
      bool header=(key=="title" || key=="collapse" || key=="headerpnl");
      ObjectSetInteger(0,Name(key),OBJPROP_TIMEFRAMES,(!panel_collapsed || header)?OBJ_ALL_PERIODS:OBJ_NO_PERIODS);
      if(!header && (ENUM_OBJECT)ObjectGetInteger(0,Name(key),OBJPROP_TYPE)==OBJ_BUTTON)
         ObjectSetInteger(0,Name(key),OBJPROP_STATE,false);
   }
   ObjectSetInteger(0,Name("background"),OBJPROP_YSIZE,panel_collapsed?38:PANEL_H);
   SetText("collapse",panel_collapsed?"+":"-");
   StateSave("collapsed",panel_collapsed?1:0);
   PanelVisibility();
   ChartRedraw();
}
void Status(string value,bool error=false)
{
   apex_status=value; apex_status_error=error;
   SetText("status",StringSubstr(value,0,47));
   ObjectSetString(0,Name("status"),OBJPROP_TOOLTIP,value);
   ObjectSetInteger(0,Name("status"),OBJPROP_COLOR,error?UI_ERROR:UI_PROFIT);
   Print("BoletaRisco: ",value);
}
bool Number(string key,double &out)
{
   string s=ObjectGetString(0,Name(key),OBJPROP_TEXT);
   StringTrimLeft(s); StringTrimRight(s); StringReplace(s,",",".");
   int dots=0,digits=0;
   for(int i=0;i<StringLen(s);i++)
   {
      ushort c=StringGetCharacter(s,i);
      if(c==46) { dots++; if(dots>1) return false; }
      else if(c>=48 && c<=57) digits++;
      else return false;
   }
   if(digits==0) return false;
   out=StringToDouble(s);
   return MathIsValidNumber(out) && out>=0;
}
double TickRound(double price)
{
   double tick=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE);
   if(tick<=0) return 0;
   return NormalizeDouble(MathRound(price/tick)*tick,_Digits);
}
bool AllowedScope(string symbol,ulong magic)
{
   if(InpScope==SCOPE_ACCOUNT) return true;
   if(InpScope==SCOPE_SYMBOL) return symbol==_Symbol;
   return magic==(InpCopyRole==COPY_FOLLOWER?InpCopyMagic:InpMagic);
}
bool SelectedPositionInScope()
{
   return AllowedScope(PositionGetString(POSITION_SYMBOL),(ulong)PositionGetInteger(POSITION_MAGIC));
}
bool SelectedOrderInScope()
{
   return AllowedScope(OrderGetString(ORDER_SYMBOL),(ulong)OrderGetInteger(ORDER_MAGIC));
}
bool NettingConflict()
{
   if((ENUM_ACCOUNT_MARGIN_MODE)AccountInfoInteger(ACCOUNT_MARGIN_MODE)==ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
      return false;
   for(int i=0;i<PositionsTotal();i++)
      if(PositionGetTicket(i)>0 && PositionGetString(POSITION_SYMBOL)==_Symbol) return true;
   for(int i=0;i<OrdersTotal();i++)
      if(OrderGetTicket(i)>0 && OrderGetString(ORDER_SYMBOL)==_Symbol) return true;
   return false;
}
bool DollarTarget(QuotePlan &p,double target)
{
   double tick_size=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE);
   if(tick_size<=0 || target<=0) return false;
   ENUM_ORDER_TYPE side=p.buy?ORDER_TYPE_BUY:ORDER_TYPE_SELL;
   long limit=p.buy?1000000000000:(long)MathFloor((p.entry-tick_size)/tick_size);
   if(limit<1) return false;
   long low=0,high=1;
   double profit=0,price=0;
   double tolerance=MathMax(0.00000001,target*0.0000000001);
   // Find a bracket in whole price ticks, then the nearest attainable target.
   while(true)
   {
      price=NormalizeDouble(p.entry+(p.buy?1:-1)*high*tick_size,_Digits);
      if(price<=0 || !OrderCalcProfit(side,_Symbol,p.volume,p.entry,price,profit)) return false;
      if(profit+tolerance>=target) break;
      if(high>=limit) return false;
      low=high;
      high=(high>limit/2)?limit:high*2;
   }
   while(high-low>1)
   {
      long mid=low+(high-low)/2;
      price=NormalizeDouble(p.entry+(p.buy?1:-1)*mid*tick_size,_Digits);
      if(!OrderCalcProfit(side,_Symbol,p.volume,p.entry,price,profit)) return false;
      if(profit+tolerance>=target) high=mid; else low=mid;
   }
   p.tp=NormalizeDouble(p.entry+(p.buy?1:-1)*high*tick_size,_Digits);
   return p.tp>0 && OrderCalcProfit(side,_Symbol,p.volume,p.entry,p.tp,p.reward) && p.reward+tolerance>=target;
}
double RiskBudget(double typed,bool percent,double balance)
{
   return percent?balance*typed/100.0:typed;
}
// Volume a fechar no botao PARCIAL: arredonda para baixo no passo e nunca deixa restar menos que o lote minimo.
double PartialVolume(double volume,double percent,double step,double minvol)
{
   if(step<=0 || minvol<=0 || volume<=0) return 0;
   double want=MathFloor(volume*percent/100.0/step+1e-9)*step;
   if(want<minvol-1e-9) return 0;
   if(volume-want<minvol-1e-9) return 0;
   return NormalizeDouble(want,8);
}
// BE automatico: R e a distancia entre a entrada e o stop atual. Stop ja na entrada ou alem nao gera nova acao.
bool AutoBEReached(bool buy,double open,double sl,double bid,double ask,double multiple)
{
   if(multiple<=0 || sl<=0) return false;
   double risk=buy?open-sl:sl-open;
   if(risk<=0) return false;
   double gain=buy?bid-open:open-ask;
   return gain>=risk*multiple-1e-9;
}
// Sequencia de stops: perda por stop soma, lucro zera, o resto (saida manual, BE) mantem.
int NextStopStreak(int streak,bool by_stop,double net)
{
   if(net>0) return 0;
   if(by_stop && net<0) return streak+1;
   return streak;
}
string PauseKey(string item)
{
   return StringFormat("BRP_%u_%I64d_%s",StableHash(AccountInfoString(ACCOUNT_SERVER)),AccountInfoInteger(ACCOUNT_LOGIN),item);
}
void PauseLoad()
{
   pause_until=GlobalVariableCheck(PauseKey("until"))?(datetime)GlobalVariableGet(PauseKey("until")):0;
   stop_streak=GlobalVariableCheck(PauseKey("streak"))?(int)GlobalVariableGet(PauseKey("streak")):0;
}
void PauseSave()
{
   GlobalVariableSet(PauseKey("until"),(double)pause_until);
   GlobalVariableSet(PauseKey("streak"),(double)stop_streak);
}
bool PauseActive() { return InpPauseMinutes>0 && pause_until>TimeCurrent(); }
int PauseMinutesLeft() { return (int)((pause_until-TimeCurrent()+59)/60); }
// Entradas (posicoes distintas) abertas desde o inicio do dia da trava diaria. Cache de 2 s; force=true recalcula.
int TradesToday(bool force=false)
{
   if(!force && GetTickCount64()-trades_cache_tick<2000) return trades_cache;
   datetime now=TimeCurrent();
   datetime start=GlobalVariableCheck(DailyKey("day"))?(datetime)DailyGet("day"):(datetime)(now-now%86400);
   ulong seen[];
   if(HistorySelect(start,now+60))
      for(int i=HistoryDealsTotal()-1;i>=0;i--)
      {
         ulong deal=HistoryDealGetTicket(i);
         if(deal==0) continue;
         if((ENUM_DEAL_ENTRY)HistoryDealGetInteger(deal,DEAL_ENTRY)!=DEAL_ENTRY_IN) continue;
         ENUM_DEAL_TYPE kind=(ENUM_DEAL_TYPE)HistoryDealGetInteger(deal,DEAL_TYPE);
         if(kind!=DEAL_TYPE_BUY && kind!=DEAL_TYPE_SELL) continue;
         if(!AllowedScope(HistoryDealGetString(deal,DEAL_SYMBOL),(ulong)HistoryDealGetInteger(deal,DEAL_MAGIC))) continue;
         ulong position=(ulong)HistoryDealGetInteger(deal,DEAL_POSITION_ID);
         bool known=false;
         for(int j=0;j<ArraySize(seen);j++) if(seen[j]==position) { known=true; break; }
         if(known) continue;
         int n=ArraySize(seen); ArrayResize(seen,n+1); seen[n]=position;
      }
   trades_cache=ArraySize(seen);
   trades_cache_tick=GetTickCount64();
   return trades_cache;
}
int OpenExposureCount()
{
   int n=0;
   for(int i=0;i<PositionsTotal();i++) if(PositionGetTicket(i)>0 && SelectedPositionInScope()) n++;
   for(int i=0;i<OrdersTotal();i++) if(OrderGetTicket(i)>0 && SelectedOrderInScope()) n++;
   return n;
}
// "HH:MM" -> minutos desde a meia-noite. Rejeita qualquer outro formato.
bool ParseClockTime(string text,int &minutes)
{
   StringTrimLeft(text); StringTrimRight(text);
   int colon=StringFind(text,":");
   if(colon<1 || colon>2 || StringLen(text)-colon-1!=2) return false;
   string h=StringSubstr(text,0,colon),m=StringSubstr(text,colon+1,2);
   for(int i=0;i<StringLen(h);i++) { ushort c=StringGetCharacter(h,i); if(c<'0' || c>'9') return false; }
   for(int i=0;i<2;i++) { ushort c=StringGetCharacter(m,i); if(c<'0' || c>'9') return false; }
   int hh=(int)StringToInteger(h),mm=(int)StringToInteger(m);
   if(hh>23 || mm>59) return false;
   minutes=hh*60+mm;
   return true;
}
bool AfterCloseTime(int now_minutes,int close_minutes) { return close_minutes>=0 && now_minutes>=close_minutes; }
bool InNewsWindow(datetime now,datetime when,int minutes)
{
   return minutes>0 && MathAbs((double)(when-now))<=minutes*60.0;
}
bool CloseAllWindow()
{
   datetime now=TimeCurrent();
   return AfterCloseTime((int)((now%86400)/60),close_all_minutes);
}
string SideText(ENUM_ORDER_TYPE type)
{
   return (type==ORDER_TYPE_BUY || type==ORDER_TYPE_BUY_LIMIT || type==ORDER_TYPE_BUY_STOP)?"COMPRA":"VENDA";
}
string DealReasonText(ENUM_DEAL_REASON reason)
{
   switch(reason)
   {
      case DEAL_REASON_SL: return "stop";
      case DEAL_REASON_TP: return "alvo";
      case DEAL_REASON_SO: return "stop out";
      case DEAL_REASON_EXPERT: return "EA";
      case DEAL_REASON_CLIENT: return "manual (terminal)";
      case DEAL_REASON_MOBILE: return "manual (celular)";
      case DEAL_REASON_WEB: return "manual (web)";
   }
   return "outro";
}
// ---- Alertas (com protecao contra repeticao em 60 s) ----
void AlertEvent(string message)
{
   PrintFormat("BoletaRisco alerta: %s",message);
   if(alert_last==message && GetTickCount64()-alert_last_tick<60000) return;
   alert_last=message; alert_last_tick=GetTickCount64();
   if(MQLInfoInteger(MQL_TESTER)) return;
   if(InpAlertPopup) Alert(message);
   if(InpAlertSound) PlaySound("alert.wav");
   if(InpAlertPush && !SendNotification(StringSubstr(message,0,250)))
      Print("BoletaRisco: SendNotification falhou (configure o MetaQuotes ID no terminal).");
}
// ---- Diario CSV (planejado x executado). Decimais com virgula e datas ISO para abrir direto no Excel em portugues ----
string JNum(double value,int digits=2)
{
   string text=DoubleToString(value,digits);
   StringReplace(text,".",",");
   return text;
}
void Journal(string event,string symbol,string side,double budget,double volume,double price,double sl,double tp,
             double est_risk,double margin,long retcode,ulong ticket,double result,string note)
{
   if(!InpJournalCSV || MQLInfoInteger(MQL_TESTER)) return;
   string file=StringFormat("BoletaRisco_Diario_%I64d.csv",AccountInfoInteger(ACCOUNT_LOGIN));
   int h=FileOpen(file,FILE_READ|FILE_WRITE|FILE_CSV|FILE_ANSI|FILE_COMMON|FILE_SHARE_READ|FILE_SHARE_WRITE,';');
   if(h==INVALID_HANDLE)
   {
      if(!journal_error_logged) { journal_error_logged=true; PrintFormat("BoletaRisco: diario CSV indisponivel (erro %d).",GetLastError()); }
      return;
   }
   if(FileSize(h)==0)
      FileWrite(h,"data_servidor","evento","simbolo","lado","risco_pedido","lote","preco","sl","tp","risco_estimado","margem","retcode","ticket_ou_posicao","resultado","nota");
   FileSeek(h,0,SEEK_END);
   string when=TimeToString(TimeTradeServer(),TIME_DATE|TIME_SECONDS);
   StringReplace(when,".","-");
   StringReplace(note,";",",");
   int digits=symbol!=""?(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS):5;
   FileWrite(h,when,event,symbol,side,JNum(budget),JNum(volume,4),JNum(price,digits),JNum(sl,digits),JNum(tp,digits),
             JNum(est_risk),JNum(margin),(string)retcode,(string)ticket,JNum(result),note);
   FileClose(h);
}
void JournalNote(string event,string note,string symbol="")
{
   Journal(event,symbol,"",0,0,0,0,0,0,0,0,0,0,note);
}
// ---- Noticias (calendario do MT5; nao funciona no testador; se indisponivel, o filtro fica inativo e isso aparece na aba REGRAS) ----
void NewsRefresh(bool force=false)
{
   if(InpNewsBlockMinutes<=0) { news_blocked=false; news_unavailable=false; return; }
   if(!force && news_tick!=0 && GetTickCount64()-news_tick<30000) return;
   news_tick=GetTickCount64();
   string raw=InpNewsCurrencies;
   if(raw=="") raw=SymbolInfoString(_Symbol,SYMBOL_CURRENCY_BASE)+","+SymbolInfoString(_Symbol,SYMBOL_CURRENCY_PROFIT);
   StringReplace(raw," ","");
   string list[];
   int count=StringSplit(raw,',',list);
   datetime now=TimeTradeServer();
   news_blocked=false; news_unavailable=false;
   for(int c=0;c<count && !news_blocked;c++)
   {
      if(list[c]=="") continue;
      StringToUpper(list[c]);
      MqlCalendarValue values[];
      ResetLastError();
      bool ok=CalendarValueHistory(values,(datetime)(now-InpNewsBlockMinutes*60),(datetime)(now+InpNewsBlockMinutes*60),NULL,list[c]);
      if(!ok && GetLastError()!=0) { news_unavailable=true; continue; }
      for(int i=0;i<ArraySize(values);i++)
      {
         MqlCalendarEvent ev;
         if(!CalendarEventById(values[i].event_id,ev)) continue;
         if((int)ev.importance<InpNewsMinImportance) continue;
         if(!InNewsWindow(now,values[i].time,InpNewsBlockMinutes)) continue;
         news_blocked=true; news_time=values[i].time; news_name=list[c]+" "+ev.name;
         break;
      }
   }
}
// ---- Fechar tudo no horario: da hora configurada ate o fim do dia do servidor ----
void CloseAllTick()
{
   if(close_all_minutes<0) return;
   if(!CloseAllWindow()) { close_all_alerted=false; close_all_warned=false; close_all_started=0; return; }
   if(GetTickCount64()-close_all_tick<3000) return;
   close_all_tick=GetTickCount64();
   int pos=0,ord=0;
   for(int i=0;i<PositionsTotal();i++) if(PositionGetTicket(i)>0 && SelectedPositionInScope()) pos++;
   for(int i=0;i<OrdersTotal();i++) if(OrderGetTicket(i)>0 && SelectedOrderInScope()) ord++;
   if(pos==0 && ord==0) { close_all_started=0; close_all_warned=false; return; }
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED)) return;
   if(close_all_started==0) close_all_started=GetTickCount64();
   if(!close_all_alerted)
   {
      close_all_alerted=true;
      string msg=StringFormat("Horario de fechamento %s: encerrando %d posicao(oes) e %d pendente(s).",InpCloseAllTime,pos,ord);
      AlertEvent(msg);
      JournalNote("FECHAR_HORARIO",msg);
   }
   else if(!close_all_warned && GetTickCount64()-close_all_started>60000)
   {
      close_all_warned=true;
      AlertEvent("Fechamento por horario NAO concluiu em 60 s. Confira a conta.");
   }
   if(ord>0) CancelOrders();
   if(pos>0) ClosePositions();
}
void AlertEdges()
{
   if(daily_locked && !prev_daily_locked)
   {
      string msg="Trava diaria ATIVADA: "+daily_message;
      AlertEvent(msg);
      JournalNote("TRAVA_DIARIA",msg);
   }
   prev_daily_locked=daily_locked;
   if(copy_source_problem && !prev_copy_problem) AlertEvent("Copy: sem sinal valido da lider ha mais de 10 s. Confira se a lider esta ativa.");
   prev_copy_problem=copy_source_problem;
}
bool EntryRulesOK(string &why)
{
   if(CloseAllWindow())
   { why="Apos o horario de fechamento ("+InpCloseAllTime+" do servidor): entradas bloqueadas."; return false; }
   if(PauseActive())
   { why=StringFormat("Pausa apos stops ativa: faltam %d min.",PauseMinutesLeft()); return false; }
   NewsRefresh(true);
   if(news_blocked)
   {
      int mins=(int)((news_time-TimeTradeServer())/60);
      why=StringFormat("Noticia de impacto: %s (%s).",StringSubstr(news_name,0,30),mins>=0?StringFormat("em %d min",mins):StringFormat("ha %d min",-mins));
      return false;
   }
   if(InpMaxTradesPerDay>0)
   {
      int trades=TradesToday(true);
      if(trades>=InpMaxTradesPerDay)
      { why=StringFormat("Limite de %d trades no dia atingido (%d).",InpMaxTradesPerDay,trades); return false; }
   }
   if(InpMaxOpenPositions>0)
   {
      int open=OpenExposureCount();
      if(open>=InpMaxOpenPositions)
      { why=StringFormat("Limite de %d posicoes/pendentes abertas atingido (%d).",InpMaxOpenPositions,open); return false; }
   }
   return true;
}
bool MakePlan(ENUM_ORDER_TYPE type,QuotePlan &p,string &why)
{
   ZeroMemory(p);
   if(AccountInfoString(ACCOUNT_CURRENCY)!="USD")
   { why="Esta versao em dolares exige conta denominada em USD."; return false; }
   p.type=type;
   p.buy=(type==ORDER_TYPE_BUY || type==ORDER_TYPE_BUY_LIMIT || type==ORDER_TYPE_BUY_STOP);
   bool market=(type==ORDER_TYPE_BUY || type==ORDER_TYPE_SELL);
   MqlTick tick;
   if(!SymbolInfoTick(_Symbol,tick) || tick.ask<=0 || tick.bid<=0)
   { why="Sem cotacao valida."; return false; }
   if(market) p.entry=p.buy?tick.ask:tick.bid;
   else if(!Number("entry",p.entry) || p.entry<=0)
   { why="Informe o preco da ordem pendente."; return false; }
   p.entry=TickRound(p.entry);
   double risk=0,stop=0,target=0;
   bool fixed=(apex_fixed_lot>0);
   if(!fixed && (!Number("risk",risk) || risk<=0))
   { why="Informe o risco em USD, maior que zero."; return false; }
   bool has_stop=(Number("stop",stop) && stop>0);
   if(!fixed && !has_stop)
   { why="Informe um stop maior que zero."; return false; }
   bool has_target=(Number("target",target) && target>0);
   if(!has_target && !apex_no_tp)
   { why="Informe o alvo em USD, maior que zero."; return false; }
   if(fixed) p.budget=0;
   else if(risk_percent)
   {
      if(InpMaxRiskPercent>0 && risk>InpMaxRiskPercent)
      { why=StringFormat("Risco de %.2f%% acima do teto de %.2f%%.",risk,InpMaxRiskPercent); return false; }
      p.budget=RiskBudget(risk,true,AccountInfoDouble(ACCOUNT_BALANCE));
      if(p.budget<=0) { why="Saldo insuficiente para o risco em %."; return false; }
   }
   else p.budget=risk;
   p.sl=has_stop?TickRound(stop):0;
   double min_distance=(double)SymbolInfoInteger(_Symbol,SYMBOL_TRADE_STOPS_LEVEL)*_Point;
   double reference=market?(p.buy?tick.bid:tick.ask):p.entry;
   if(has_stop)
   {
      double distance=p.buy?p.entry-p.sl:p.sl-p.entry;
      if(p.sl<=0 || distance<=0)
      { why="Stop deve ficar abaixo da compra ou acima da venda."; return false; }
      if((p.buy?(reference-p.sl):(p.sl-reference))+1e-10<min_distance)
      { why="Stop muito proximo para as regras do ativo."; return false; }
   }
   if(!market)
   {
      double gap=0;
      if(type==ORDER_TYPE_BUY_LIMIT) gap=tick.ask-p.entry;
      if(type==ORDER_TYPE_SELL_LIMIT) gap=p.entry-tick.bid;
      if(type==ORDER_TYPE_BUY_STOP) gap=p.entry-tick.ask;
      if(type==ORDER_TYPE_SELL_STOP) gap=tick.bid-p.entry;
      if(gap<=0 || gap+1e-10<min_distance)
      { why="Preco pendente no lado errado ou perto do mercado."; return false; }
   }
   ENUM_ORDER_TYPE side=p.buy?ORDER_TYPE_BUY:ORDER_TYPE_SELL;
   double minvol=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MIN);
   double maxvol=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MAX);
   double step=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_STEP);
   if(minvol<=0 || step<=0)
   { why="Especificacao de lote invalida no ativo."; return false; }
   if(fixed)
   {
      // Lote fixo vindo do Apex: arredonda para baixo no passo do ativo.
      p.volume=NormalizeDouble(MathFloor(apex_fixed_lot/step+0.000000001)*step,8);
      if(p.volume<minvol) { why=StringFormat("Lote abaixo do minimo do ativo (%.8g).",minvol); return false; }
      if(p.volume>maxvol) { why=StringFormat("Lote acima do maximo do ativo (%.8g).",maxvol); return false; }
      p.loss=0;
      double fixed_result=0;
      if(has_stop && OrderCalcProfit(side,_Symbol,p.volume,p.entry,p.sl,fixed_result))
         p.loss=-fixed_result+InpCommissionPerLotUSD*p.volume;
   }
   else
   {
      double ref_loss=0;
      if(!OrderCalcProfit(side,_Symbol,minvol,p.entry,p.sl,ref_loss) || ref_loss>=0)
      { why="Nao foi possivel calcular a perda no stop."; return false; }
      double raw=p.budget/((-ref_loss/minvol)+InpCommissionPerLotUSD);
      // Compensate floating-point noise at an exact lot-step boundary; verify money risk below.
      p.volume=NormalizeDouble(MathFloor(MathMin(raw,maxvol)/step+0.000000001)*step,8);
      if(p.volume<minvol)
      { why="Lote minimo excede o risco informado. Ordem bloqueada."; return false; }
      double result=0;
      if(!OrderCalcProfit(side,_Symbol,p.volume,p.entry,p.sl,result))
      { why="Falha ao conferir o risco calculado."; return false; }
      p.loss=-result+InpCommissionPerLotUSD*p.volume;
      // Never round the lot up to the broker minimum or above the requested budget.
      if(p.loss>p.budget+0.0000001)
      { why="Lote calculado excedeu o risco. Ordem bloqueada."; return false; }
   }
   if(has_target)
   {
      if(!DollarTarget(p,target))
      { why="Nao foi possivel calcular o preco do alvo em USD."; return false; }
      if((p.buy?(p.tp-reference):(reference-p.tp))+1e-10<min_distance)
      { why="Alvo em USD muito proximo para as regras do ativo."; return false; }
   }
   else p.tp=0;
   if(!OrderCalcMargin(side,_Symbol,p.volume,p.entry,p.margin))
   { why="Falha ao estimar a margem necessaria."; return false; }
   double usable=AccountInfoDouble(ACCOUNT_MARGIN_FREE)*(1.0-InpFreeMarginReservePercent/100.0);
   if(p.margin>usable || usable<=0)
   { why="Margem livre insuficiente, considerando a reserva."; return false; }
   return true;
}

string TradingBlockReason()
{
   bool tester=(bool)MQLInfoInteger(MQL_TESTER);
   if(!tester && !TerminalInfoInteger(TERMINAL_CONNECTED)) return "Terminal desconectado.";
   if(!tester && !TerminalInfoInteger(TERMINAL_TRADE_ALLOWED)) return "Algo Trading desligado neste MT5.";
   if(!MQLInfoInteger(MQL_TRADE_ALLOWED)) return "Permissao de EA desativada neste grafico.";
   if(!AccountInfoInteger(ACCOUNT_TRADE_ALLOWED)) return "Conta sem permissao para negociar.";
   if(!AccountInfoInteger(ACCOUNT_TRADE_EXPERT)) return "Conta sem permissao de negociacao por EA.";
   return "";
}
bool TradingReady()
{
   string reason=TradingBlockReason();
   if(reason!="") { Status(reason,true); return false; }
   return true;
}
string permission_snapshot="";
void PermissionDiagnostic(bool force=false)
{
   string snapshot=StringFormat("%d|%d|%d|%d|%d|%d",(int)MQLInfoInteger(MQL_TESTER),
      (int)TerminalInfoInteger(TERMINAL_CONNECTED),(int)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED),
      (int)MQLInfoInteger(MQL_TRADE_ALLOWED),(int)AccountInfoInteger(ACCOUNT_TRADE_ALLOWED),
      (int)AccountInfoInteger(ACCOUNT_TRADE_EXPERT));
   if(!force && snapshot==permission_snapshot) return;
   permission_snapshot=snapshot;
   PrintFormat("BoletaRisco permissoes: conectado=%d AlgoTradingMT5=%d permissaoEAnoGrafico=%d contaNegociacao=%d contaEAs=%d",
      (int)TerminalInfoInteger(TERMINAL_CONNECTED),(int)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED),
      (int)MQLInfoInteger(MQL_TRADE_ALLOWED),(int)AccountInfoInteger(ACCOUNT_TRADE_ALLOWED),
      (int)AccountInfoInteger(ACCOUNT_TRADE_EXPERT));
   string reason=TradingBlockReason();
   if(reason!="") Status(reason,true);
   else if(!force) Status("Permissoes liberadas. Nenhuma ordem enviada.");
}
void SendEntry(ENUM_ORDER_TYPE type)
{
   if(InpCopyRole==COPY_FOLLOWER) { Status("SEGUIDOR: entradas manuais bloqueadas nesta boleta.",true); return; }
   if(!TradingReady()) return;
   if(graph_drag_object!="")
   {
      Status("Aguarde o ajuste da linha terminar antes de enviar.",true); return;
   }
   if(!DailyGuard()) { JournalNote("BLOQUEIO",daily_message,_Symbol); Status(daily_message,true); return; }
   string rules_why;
   if(!EntryRulesOK(rules_why)) { JournalNote("BLOQUEIO",rules_why,_Symbol); Status(rules_why,true); return; }
   if(NettingConflict())
   { Status("Netting: encerre posicao/cancele pendentes deste ativo primeiro.",true); return; }
   if(InpMaxSpreadPoints>0 && SymbolInfoInteger(_Symbol,SYMBOL_SPREAD)>InpMaxSpreadPoints)
   {
      string spread_why=StringFormat("Spread %d pts acima do limite %d. Ordem bloqueada.",(int)SymbolInfoInteger(_Symbol,SYMBOL_SPREAD),InpMaxSpreadPoints);
      JournalNote("BLOQUEIO",spread_why,_Symbol); Status(spread_why,true); return;
   }
   QuotePlan p; string why;
   if(!MakePlan(type,p,why)) { Status(why,true); return; }
   apex_plan=p; apex_plan_valid=true;
   bool market=(type==ORDER_TYPE_BUY || type==ORDER_TYPE_SELL);
   MqlTradeRequest req={}; MqlTradeCheckResult check={}; MqlTradeResult result={};
   req.action=market?TRADE_ACTION_DEAL:TRADE_ACTION_PENDING;
   req.symbol=_Symbol; req.magic=InpMagic; req.type=type;
   req.volume=p.volume; req.price=p.entry; req.sl=p.sl; req.tp=p.tp;
   req.deviation=InpDeviationPoints; req.comment="BoletaRisco manual";
   req.type_time=ORDER_TIME_GTC;
   req.type_filling=ORDER_FILLING_RETURN;
   if(market)
   {
      long fill=SymbolInfoInteger(_Symbol,SYMBOL_FILLING_MODE);
      if((fill & SYMBOL_FILLING_FOK)!=0) req.type_filling=ORDER_FILLING_FOK;
      else if((fill & SYMBOL_FILLING_IOC)!=0) req.type_filling=ORDER_FILLING_IOC;
      else if((ENUM_SYMBOL_TRADE_EXECUTION)SymbolInfoInteger(_Symbol,SYMBOL_TRADE_EXEMODE)==SYMBOL_TRADE_EXECUTION_MARKET)
      { Status("Ativo sem politica de execucao a mercado suportada.",true); return; }
   }
   ResetLastError();
   if(!OrderCheck(req,check))
   { Status(StringFormat("OrderCheck: %u %s (erro %d)",check.retcode,check.comment,GetLastError()),true); return; }
   if(!OrderSend(req,result))
   {
      Journal("ENTRADA_FALHOU",_Symbol,SideText(type),p.budget,p.volume,p.entry,p.sl,p.tp,p.loss,p.margin,(long)result.retcode,result.order,0,result.comment);
      Status(StringFormat("Envio falhou: %u %s; confira a conta antes de repetir.",result.retcode,result.comment),true); return;
   }
   bool ok=(result.retcode==TRADE_RETCODE_DONE || result.retcode==TRADE_RETCODE_PLACED || result.retcode==TRADE_RETCODE_DONE_PARTIAL);
   if(ok) apex_ticket=result.order;
   Status(StringFormat("%u: %s | lote %.8f",result.retcode,result.comment,p.volume),!ok);
   TradesToday(true); // atualiza o contador logo apos o envio
   Journal(ok?"ENTRADA":"ENTRADA_FALHOU",_Symbol,SideText(type),p.budget,p.volume,p.entry,p.sl,p.tp,p.loss,p.margin,(long)result.retcode,result.order,0,market?"mercado":"pendente");
   PrintFormat("Plano enviado: entrada=%s SL=%s TP=%s risco estimado=%.2f margem=%.2f ticket=%I64u deal=%I64u",
               DoubleToString(p.entry,_Digits),DoubleToString(p.sl,_Digits),DoubleToString(p.tp,_Digits),p.loss,p.margin,result.order,result.deal);
}
bool ConfirmBulk(string action)
{
   if(armed==action && GetTickCount64()<armed_until)
   { armed=""; return true; }
   armed=action; armed_until=GetTickCount64()+5000;
   Status("Clique no mesmo botao em ate 5s para confirmar: "+action);
   return false;
}
bool ConfirmKey(string action)
{
   if(armed==action && GetTickCount64()<armed_until)
   { armed=""; return true; }
   armed=action; armed_until=GetTickCount64()+5000;
   Status("Atalho: aperte de novo em ate 5 s para "+action+".",true);
   return false;
}
bool TradeResultOK(bool called)
{
   uint code=trade.ResultRetcode();
   return called && (code==TRADE_RETCODE_DONE || code==TRADE_RETCODE_DONE_PARTIAL || code==TRADE_RETCODE_NO_CHANGES);
}
void ClosePositions()
{
   int ok=0,fail=0;
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || !SelectedPositionInScope()) continue;
      string symbol=PositionGetString(POSITION_SYMBOL);
      trade.SetTypeFillingBySymbol(symbol);
      if(TradeResultOK(trade.PositionClose(ticket,InpDeviationPoints))) ok++;
      else { fail++; PrintFormat("Fechamento %I64u: %u %s",ticket,trade.ResultRetcode(),trade.ResultRetcodeDescription()); }
   }
   Status(StringFormat("Fechamentos aceitos: %d | falhas: %d. Confira posicoes restantes.",ok,fail),fail>0);
}
void CancelOrders()
{
   int ok=0,fail=0;
   for(int i=OrdersTotal()-1;i>=0;i--)
   {
      ulong ticket=OrderGetTicket(i);
      if(ticket==0 || !SelectedOrderInScope()) continue;
      if(TradeResultOK(trade.OrderDelete(ticket))) ok++;
      else { fail++; PrintFormat("Cancelamento %I64u: %u %s",ticket,trade.ResultRetcode(),trade.ResultRetcodeDescription()); }
   }
   Status(StringFormat("Pendentes canceladas: %d | falhas: %d",ok,fail),fail>0);
}
void BreakEven()
{
   int ok=0,skip=0,fail=0;
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || !SelectedPositionInScope()) continue;
      string symbol=PositionGetString(POSITION_SYMBOL);
      bool buy=(ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE)==POSITION_TYPE_BUY;
      double point=SymbolInfoDouble(symbol,SYMBOL_POINT),size=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE);
      MqlTick tick;
      if(size<=0 || !SymbolInfoTick(symbol,tick)) { fail++; continue; }
      int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
      double desired=PositionGetDouble(POSITION_PRICE_OPEN)+(buy?1:-1)*InpBEOffsetPoints*point;
      desired=NormalizeDouble((buy?MathCeil(desired/size):MathFloor(desired/size))*size,digits);
      double old=PositionGetDouble(POSITION_SL);
      double min_distance=(double)MathMax(SymbolInfoInteger(symbol,SYMBOL_TRADE_STOPS_LEVEL),SymbolInfoInteger(symbol,SYMBOL_TRADE_FREEZE_LEVEL))*point;
      double distance=buy?tick.bid-desired:desired-tick.ask;
      // Do not worsen an existing stop or put BE beyond the current market.
      if(distance<=0 || distance<min_distance || (old>0 && (buy?old>=desired:old<=desired)))
      { skip++; continue; }
      if(TradeResultOK(trade.PositionModify(ticket,desired,PositionGetDouble(POSITION_TP)))) ok++;
      else { fail++; PrintFormat("BE %I64u: %u %s",ticket,trade.ResultRetcode(),trade.ResultRetcodeDescription()); }
   }
   Status(StringFormat("BE: %d | sem alteracao: %d | falhas: %d",ok,skip,fail),fail>0);
}
bool AbeReady(ulong ticket)
{
   for(int i=0;i<ArraySize(abe_ticket);i++)
      if(abe_ticket[i]==ticket) return GetTickCount64()-abe_at[i]>=3000;
   return true;
}
void AbeClear(ulong ticket)
{
   for(int i=0;i<ArraySize(abe_ticket);i++)
      if(abe_ticket[i]==ticket)
      {
         int last=ArraySize(abe_ticket)-1;
         abe_ticket[i]=abe_ticket[last]; abe_at[i]=abe_at[last];
         ArrayResize(abe_ticket,last); ArrayResize(abe_at,last);
         return;
      }
}
void AbeFail(ulong ticket)
{
   for(int i=0;i<ArraySize(abe_ticket);i++)
      if(abe_ticket[i]==ticket) { abe_at[i]=GetTickCount64(); return; }
   int n=ArraySize(abe_ticket);
   ArrayResize(abe_ticket,n+1); ArrayResize(abe_at,n+1);
   abe_ticket[n]=ticket; abe_at[n]=GetTickCount64();
}
// Move o stop para a entrada (+ offset) quando o ganho atinge InpAutoBEMultipleR vezes o risco inicial.
void AutoBreakEven()
{
   if(InpAutoBEMultipleR<=0 || InpCopyRole==COPY_FOLLOWER) return;
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED)) return;
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || !SelectedPositionInScope() || !AbeReady(ticket)) continue;
      string symbol=PositionGetString(POSITION_SYMBOL);
      bool buy=(ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE)==POSITION_TYPE_BUY;
      double open=PositionGetDouble(POSITION_PRICE_OPEN),old=PositionGetDouble(POSITION_SL);
      MqlTick tick;
      if(!SymbolInfoTick(symbol,tick)) continue;
      if(!AutoBEReached(buy,open,old,tick.bid,tick.ask,InpAutoBEMultipleR)) continue;
      double point=SymbolInfoDouble(symbol,SYMBOL_POINT),size=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE);
      if(size<=0) continue;
      int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
      double desired=open+(buy?1:-1)*InpBEOffsetPoints*point;
      desired=NormalizeDouble((buy?MathCeil(desired/size):MathFloor(desired/size))*size,digits);
      double min_distance=(double)MathMax(SymbolInfoInteger(symbol,SYMBOL_TRADE_STOPS_LEVEL),SymbolInfoInteger(symbol,SYMBOL_TRADE_FREEZE_LEVEL))*point;
      double distance=buy?tick.bid-desired:desired-tick.ask;
      if(distance<=0 || distance<min_distance || (old>0 && (buy?old>=desired:old<=desired))) continue;
      if(TradeResultOK(trade.PositionModify(ticket,desired,PositionGetDouble(POSITION_TP))))
      { AbeClear(ticket); PrintFormat("BE automatico %I64u (%s): stop movido para %s.",ticket,symbol,DoubleToString(desired,digits)); JournalNote("BE_AUTO",StringFormat("ticket %I64u stop %s",ticket,DoubleToString(desired,digits)),symbol); }
      else
      { AbeFail(ticket); PrintFormat("BE automatico %I64u: %u %s",ticket,trade.ResultRetcode(),trade.ResultRetcodeDescription()); }
   }
}
void ClosePartial()
{
   int ok=0,skip=0,fail=0;
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || !SelectedPositionInScope()) continue;
      string symbol=PositionGetString(POSITION_SYMBOL);
      double part=PartialVolume(PositionGetDouble(POSITION_VOLUME),InpPartialClosePercent,
                                SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP),SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN));
      if(part<=0) { skip++; continue; }
      trade.SetTypeFillingBySymbol(symbol);
      if(TradeResultOK(trade.PositionClosePartial(ticket,part,InpDeviationPoints))) ok++;
      else { fail++; PrintFormat("Parcial %I64u: %u %s",ticket,trade.ResultRetcode(),trade.ResultRetcodeDescription()); }
   }
   Status(StringFormat("Parcial %.0f%%: %d | volume pequeno demais: %d | falhas: %d",InpPartialClosePercent,ok,skip,fail),fail>0);
   JournalNote("PARCIAL",StringFormat("%.0f%%: ok %d, pequeno %d, falhas %d",InpPartialClosePercent,ok,skip,fail));
}
void ToggleRiskMode()
{
   double typed=0,balance=AccountInfoDouble(ACCOUNT_BALANCE);
   if(!Number("risk",typed) || typed<=0) typed=InpInitialRiskUSD;
   if(balance>0)
   {
      // Converte para manter o mesmo risco: US$ 50 numa conta de 10000 vira 0.50%.
      typed=risk_percent?balance*typed/100.0:typed/balance*100.0;
      SetText("risk",DoubleToString(typed,2));
   }
   risk_percent=!risk_percent;
   StateSave("riskpct",risk_percent?1:0);
   armed="";
}
void SyncStopLine(bool initialize=false)
{
   graph_preview_valid=false;
   graph_drag_object="";
   if(!graph_visible) { ObjectDelete(0,Name("stopline")); return; }
   double stop=0;
   if(!Number("stop",stop) || stop<=0)
   {
      if(!initialize) { ObjectDelete(0,Name("stopline")); return; }
      MqlTick tick;
      if(!SymbolInfoTick(_Symbol,tick)) return;
      stop=TickRound(tick.bid-300*_Point);
      if(stop<=0) return;
      SetText("stop",DoubleToString(stop,_Digits));
   }
   string n=Name("stopline");
   if(ObjectFind(0,n)<0) ObjectCreate(0,n,OBJ_HLINE,0,0,stop);
   ObjectSetDouble(0,n,OBJPROP_PRICE,TickRound(stop));
   ObjectSetInteger(0,n,OBJPROP_COLOR,ChartIsLight()?C'190,40,60':clrSalmon);
   ObjectSetInteger(0,n,OBJPROP_STYLE,STYLE_DASH);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,true);
   ObjectSetInteger(0,n,OBJPROP_SELECTED,true);
   ObjectSetInteger(0,n,OBJPROP_ZORDER,40);
   ObjectSetString(0,n,OBJPROP_TOOLTIP,"Arraste para definir o preco do stop. Nao envia ordens.");
}
bool PreviewPlan(QuotePlan &p,string &why)
{
   double entry,stop;
   if(Number("entry",entry) && entry>0 && Number("stop",stop) && stop>0)
   {
      MqlTick tick;
      if(!SymbolInfoTick(_Symbol,tick)) { why="Sem cotacao."; return false; }
      if(stop<entry) return MakePlan(entry<tick.ask?ORDER_TYPE_BUY_LIMIT:ORDER_TYPE_BUY_STOP,p,why);
      return MakePlan(entry>tick.bid?ORDER_TYPE_SELL_LIMIT:ORDER_TYPE_SELL_STOP,p,why);
   }
   if(MakePlan(ORDER_TYPE_BUY,p,why)) return true;
   return MakePlan(ORDER_TYPE_SELL,p,why);
}
string OrderCaption(ENUM_ORDER_TYPE type)
{
   switch(type)
   {
      case ORDER_TYPE_BUY: return "Compra mercado";
      case ORDER_TYPE_SELL: return "Venda mercado";
      case ORDER_TYPE_BUY_LIMIT: return "Compra limite";
      case ORDER_TYPE_SELL_LIMIT: return "Venda limite";
      case ORDER_TYPE_BUY_STOP: return "Compra stop";
      case ORDER_TYPE_SELL_STOP: return "Venda stop";
   }
   return "Ordem";
}
string MoneySigned(double value,string currency)
{
   if(MathAbs(value)<0.005) value=0;
   return (value>0?"+":(value<0?"-":""))+currency+" "+DoubleToString(MathAbs(value),2);
}
void ApplyChartLayout()
{
   if(!InpReserveRightMargin || !InpChartTradeLines) return;
   int width=(int)ChartGetInteger(0,CHART_WIDTH_IN_PIXELS);
   if(width<=0) return;
   double percent=MathMin(50.0,MathMax(20.0,340.0/width*100.0));
   if(!ChartGetInteger(0,CHART_SHIFT)) ChartSetInteger(0,CHART_SHIFT,true);
   if(MathAbs(ChartGetDouble(0,CHART_SHIFT_SIZE)-percent)>0.1)
      ChartSetDouble(0,CHART_SHIFT_SIZE,percent);
}
bool ApplyPreviewDrag(string object)
{
   if(!graph_preview_valid || busy) return false;
   bool stop=(object==Name("chart_preview_sl_line"));
   if(!stop && object!=Name("chart_preview_tp_line")) return false;
   graph_drag_object="";
   double price=TickRound(ObjectGetDouble(0,object,OBJPROP_PRICE));
   if(price<=0) return false;
   double seen=stop?graph_preview_sl_seen:graph_preview_tp_seen;
   double tick_size=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE);
   if(tick_size>0 && MathAbs(price-seen)<=tick_size/2) return false;
   armed="";
   if(stop)
   {
      // Crossing entry changes ONLY the staged preview direction. PreviewPlan
      // validates the new side against bid/ask, stop distance, volume and margin.
      // Live positions are handled by ApplyLiveTradeDrag and are never reversed here.
      string old=ObjectGetString(0,Name("stop"),OBJPROP_TEXT);
      SetText("stop",DoubleToString(price,_Digits));
      QuotePlan proposed; string why;
      if(!PreviewPlan(proposed,why))
      { SetText("stop",old); Status("Stop nao aplicado: "+why,true); return false; }
      SyncStopLine();
      tester_stop_snapshot=price;
      Status(proposed.buy?"Previa COMPRA: lote recalculado; risco mantido.":"Previa VENDA: lote recalculado; risco mantido.");
   }
   else
   {
      double target=0;
      if(!GraphProfit(graph_preview.buy,graph_preview.volume,graph_preview.entry,price,target) || target<0.01)
      { Status("O alvo precisa ficar a favor da entrada.",true); return false; }
      SetText("target",DoubleToString(target,2));
      Status("Alvo ajustado para US$ "+DoubleToString(target,2));
   }
   graph_preview_valid=false;
   return true;
}
bool ParseTradeLine(string object,bool &pending,ulong &ticket,bool &stop)
{
   string start=Name("chart_pos_"); pending=false;
   if(StringFind(object,start)!=0)
   { start=Name("chart_ord_"); pending=true; if(StringFind(object,start)!=0) return false; }
   string tail=StringSubstr(object,StringLen(start));
   int cut=StringFind(tail,"_");
   if(cut<=0) return false;
   ticket=(ulong)StringToInteger(StringSubstr(tail,0,cut));
   string suffix=StringSubstr(tail,cut);
   stop=(suffix=="_sl_line");
   return ticket>0 && (stop || suffix=="_tp_line");
}
bool ApplyLiveTradeDrag(string object)
{
   bool pending,stop; ulong ticket;
   if(!ParseTradeLine(object,pending,ticket,stop) || busy || !TradingReady()) return false;
   graph_drag_object="";
   double price=TickRound(ObjectGetDouble(0,object,OBJPROP_PRICE));
   if(price<=0) return false;
   bool called=false;
   if(pending)
   {
      if(!OrderSelect(ticket) || OrderGetString(ORDER_SYMBOL)!=_Symbol || !SelectedOrderInScope())
      { Status("Ordem ausente ou fora do escopo.",true); return false; }
      double sl=OrderGetDouble(ORDER_SL),tp=OrderGetDouble(ORDER_TP);
      if(MathAbs(price-(stop?sl:tp))<SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE)/2) return true;
      if(stop) sl=price; else tp=price;
      called=trade.OrderModify(ticket,OrderGetDouble(ORDER_PRICE_OPEN),sl,tp,
               (ENUM_ORDER_TYPE_TIME)OrderGetInteger(ORDER_TYPE_TIME),
               (datetime)OrderGetInteger(ORDER_TIME_EXPIRATION),OrderGetDouble(ORDER_PRICE_STOPLIMIT));
   }
   else
   {
      if(!PositionSelectByTicket(ticket) || PositionGetString(POSITION_SYMBOL)!=_Symbol || !SelectedPositionInScope())
      { Status("Posicao ausente ou fora do escopo.",true); return false; }
      double sl=PositionGetDouble(POSITION_SL),tp=PositionGetDouble(POSITION_TP);
      if(MathAbs(price-(stop?sl:tp))<SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE)/2) return true;
      if(stop) sl=price; else tp=price;
      called=trade.PositionModify(ticket,sl,tp);
   }
   bool ok=TradeResultOK(called);
   string protection=stop?"Stop":"Alvo";
   if(ok) Status(protection+" atualizado. Volume preservado.");
   else Status("Ajuste nao confirmado: "+trade.ResultRetcodeDescription()+". Confira a conta.",true);
   return ok;
}
bool ApplyGraphDrag(string object)
{
   if(object==Name("chart_preview_sl_line") || object==Name("chart_preview_tp_line"))
      return ApplyPreviewDrag(object);
   return ApplyLiveTradeDrag(object);
}
bool SyncDraggedBadge(int index)
{
   if(index<0 || index>=ArraySize(graph_edit_names) || graph_edit_badge_y[index]<0) return false;
   string line=graph_edit_names[index];
   string badge=StringSubstr(line,0,StringLen(line)-5)+"_badge";
   if(ObjectFind(0,badge)<0) return false;
   int delta=(int)ObjectGetInteger(0,badge,OBJPROP_YDISTANCE)-graph_edit_badge_y[index];
   if(delta==0) return false;
   int x,y,window=0;
   datetime bar=iTime(_Symbol,_Period,0),time;
   double price;
   if(!ChartTimePriceToXY(0,0,bar,graph_edit_prices[index],x,y)) return false;
   int middle=(int)ChartGetInteger(0,CHART_WIDTH_IN_PIXELS)/2;
   if(!ChartXYToTimePrice(0,middle,y+delta,window,time,price) || window!=0 || price<=0) return false;
   return ObjectSetDouble(0,line,OBJPROP_PRICE,TickRound(price));
}
string GraphDraggedLine(string object)
{
   for(int i=0;i<ArraySize(graph_edit_names);i++)
   {
      string line=graph_edit_names[i];
      if(object==line) return line;
      if(object==StringSubstr(line,0,StringLen(line)-5)+"_badge")
      { SyncDraggedBadge(i); return line; }
   }
   return "";
}
void PollGraphDrags()
{
   if(!graph_visible || chart_mouse_down || busy) return;
   double tick=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE);
   if(tick<=0) return;
   string moved="";
   double original=0;
   for(int i=0;i<ArraySize(graph_edit_names);i++)
   {
      SyncDraggedBadge(i);
      string candidate=graph_edit_names[i];
      if(ObjectFind(0,candidate)>=0 && MathAbs(ObjectGetDouble(0,candidate,OBJPROP_PRICE)-graph_edit_prices[i])>tick/2)
      { moved=candidate; original=graph_edit_prices[i]; break; }
   }
   if(moved=="")
   { graph_drag_object=""; return; }
   double price=ObjectGetDouble(0,moved,OBJPROP_PRICE);
   ulong now=GetTickCount64();
   if(graph_drag_object!=moved || MathAbs(price-graph_drag_price)>tick/2)
   {
      graph_drag_object=moved; graph_drag_price=price; graph_drag_changed=now;
      return;
   }
   // Tester lacks native drag-end events: accept only after movement stabilizes.
   if(now-graph_drag_changed<500) return;
   graph_drag_object="";
   if(!ApplyGraphDrag(moved)) ObjectSetDouble(0,moved,OBJPROP_PRICE,original);
   Refresh();
}
void GraphKeep(string n)
{
   int count=ArraySize(graph_seen);
   ArrayResize(graph_seen,count+1); graph_seen[count]=n;
}
void GraphDeleteStale()
{
   string graph_prefix=Name("chart_");
   for(int i=ObjectsTotal(0)-1;i>=0;i--)
   {
      string n=ObjectName(0,i);
      if(StringFind(n,graph_prefix)!=0) continue;
      bool found=false;
      for(int j=0;j<ArraySize(graph_seen);j++) if(graph_seen[j]==n) { found=true; break; }
      if(!found) ObjectDelete(0,n);
   }
}
bool GraphHasDrawings()
{
   if(ObjectFind(0,Name("stopline"))>=0) return true;
   for(int i=ObjectsTotal(0)-1;i>=0;i--)
      if(StringFind(ObjectName(0,i),Name("chart_"))==0) return true;
   return false;
}
void ToggleTradeLines()
{
   armed=""; graph_drag_object=""; graph_preview_valid=false;
   if(graph_visible && GraphHasDrawings())
   {
      graph_visible=false;
      ArrayResize(graph_seen,0); ArrayResize(graph_edit_names,0); ArrayResize(graph_edit_prices,0); ArrayResize(graph_edit_badge_y,0);
      GraphDeleteStale(); ObjectDelete(0,Name("stopline"));
      // 2.14: ocultar tira so os desenhos da boleta; as linhas de negociacao do proprio MT5
      // (entrada, stop e alvo das posicoes e ordens) aparecem no lugar, para nunca ficar sem nenhuma.
      ChartSetInteger(0,CHART_SHOW_TRADE_LEVELS,true);
      SetText("markstop","MOSTRAR STOP/ALVO");
      Status("Desenhos da boleta ocultos. Posicoes e ordens seguem com as linhas do MT5.");
      return;
   }
   graph_visible=true;
   ChartSetInteger(0,CHART_SHOW_TRADE_LEVELS,chart_old_trade_levels);
   SyncStopLine(true);
   Status("Linhas visiveis. Selecione e arraste o stop ou alvo.");
}
int GraphBadgeSlot(int price_y,int height)
{
   for(int step=0;step<40;step++)
   {
      int candidate=price_y+((step%2==0)?1:-1)*((step+1)/2)*28;
      if(candidate<16 || candidate>height-20) continue;
      bool free=true;
      for(int i=0;i<ArraySize(graph_label_y);i++)
         if(MathAbs(candidate-graph_label_y[i])<28) { free=false; break; }
      if(free)
      {
         int count=ArraySize(graph_label_y); ArrayResize(graph_label_y,count+1);
         graph_label_y[count]=candidate; return candidate;
      }
   }
   return -1;
}
void GraphLine(string key,double price,string caption,color ink,color background,bool preview)
{
   if(price<=0) return;
   string n=Name("chart_"+key+"_line"); GraphKeep(n);
   bool created=(ObjectFind(0,n)<0);
   bool protection=(StringSubstr(key,StringLen(key)-3)=="_sl" || StringSubstr(key,StringLen(key)-3)=="_tp");
   bool draggable=protection && (preview || StringFind(key,"pos_")==0 || StringFind(key,"ord_")==0);
   int edit_index=-1;
   if(draggable)
   {
      int count=ArraySize(graph_edit_names);
      ArrayResize(graph_edit_names,count+1); ArrayResize(graph_edit_prices,count+1); ArrayResize(graph_edit_badge_y,count+1);
      graph_edit_names[count]=n; graph_edit_prices[count]=price;
      graph_edit_badge_y[count]=-1; edit_index=count;
   }
   if(created) ObjectCreate(0,n,OBJ_HLINE,0,0,price);
   double tick_size=SymbolInfoDouble(_Symbol,SYMBOL_TRADE_TICK_SIZE);
   if(created || MathAbs(ObjectGetDouble(0,n,OBJPROP_PRICE)-price)>tick_size/2)
      ObjectSetDouble(0,n,OBJPROP_PRICE,price);
   ObjectSetInteger(0,n,OBJPROP_COLOR,ink);
   ObjectSetInteger(0,n,OBJPROP_WIDTH,preview?1:2);
   ObjectSetInteger(0,n,OBJPROP_STYLE,preview?STYLE_DASH:STYLE_SOLID);
   ObjectSetInteger(0,n,OBJPROP_BACK,true); // price line behind opaque panel; badge stays interactive
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,draggable);
   ObjectSetInteger(0,n,OBJPROP_ZORDER,draggable?50:0);
   if(created && draggable) ObjectSetInteger(0,n,OBJPROP_SELECTED,true);
   ObjectSetString(0,n,OBJPROP_TOOLTIP,(draggable?(preview?"Arraste para ajustar a previa. ":"Arraste para modificar o stop/alvo desta operacao. "):"")+caption+" | "+DoubleToString(price,_Digits));
   int width=(int)ChartGetInteger(0,CHART_WIDTH_IN_PIXELS);
   int height=(int)ChartGetInteger(0,CHART_HEIGHT_IN_PIXELS);
   int x,y;
   datetime bar=iTime(_Symbol,_Period,0);
   // Keep the compact panel clear; off-screen prices retain the line tooltip.
   if(width<820 || !ChartTimePriceToXY(0,0,bar,price,x,y) || y<16 || y>height-20) return;
   int price_y=y;
   y=GraphBadgeSlot(y,height);
   if(y<0) return;
   int badge_width=(int)MathMin(300.0,MathMax(170.0,StringLen(caption)*5.6+22.0)); // largura pelo texto
   int left=width-badge_width-8; // tuck labels against the right edge, without shifting candles
   if(y!=price_y)
   {
      string leader=Name("chart_"+key+"_leader"); GraphKeep(leader);
      if(ObjectFind(0,leader)<0) ObjectCreate(0,leader,OBJ_RECTANGLE_LABEL,0,0,0);
      ObjectSetInteger(0,leader,OBJPROP_XDISTANCE,left);
      ObjectSetInteger(0,leader,OBJPROP_YDISTANCE,MathMin(price_y,y));
      ObjectSetInteger(0,leader,OBJPROP_XSIZE,2);
      ObjectSetInteger(0,leader,OBJPROP_YSIZE,MathAbs(price_y-y));
      ObjectSetInteger(0,leader,OBJPROP_BGCOLOR,ink);
      ObjectSetInteger(0,leader,OBJPROP_BORDER_TYPE,BORDER_FLAT);
      ObjectSetInteger(0,leader,OBJPROP_SELECTABLE,false);
   }
   string badge=Name("chart_"+key+"_badge"); GraphKeep(badge);
   bool badge_created=(ObjectFind(0,badge)<0);
   if(badge_created) ObjectCreate(0,badge,OBJ_RECTANGLE_LABEL,0,0,0);
   if((int)ObjectGetInteger(0,badge,OBJPROP_XDISTANCE)!=left) ObjectSetInteger(0,badge,OBJPROP_XDISTANCE,left);
   if((int)ObjectGetInteger(0,badge,OBJPROP_YDISTANCE)!=y-13) ObjectSetInteger(0,badge,OBJPROP_YDISTANCE,y-13);
   ObjectSetInteger(0,badge,OBJPROP_XSIZE,badge_width);
   ObjectSetInteger(0,badge,OBJPROP_YSIZE,24);
   ObjectSetInteger(0,badge,OBJPROP_BGCOLOR,background);
   ObjectSetInteger(0,badge,OBJPROP_BORDER_TYPE,BORDER_FLAT);
   ObjectSetInteger(0,badge,OBJPROP_SELECTABLE,draggable);
   ObjectSetInteger(0,badge,OBJPROP_ZORDER,draggable?60:0);
   if(badge_created && draggable) ObjectSetInteger(0,badge,OBJPROP_SELECTED,true);
   if(edit_index>=0) graph_edit_badge_y[edit_index]=y-13;
   ObjectSetString(0,badge,OBJPROP_TOOLTIP,caption);
   string label=Name("chart_"+key+"_text"); GraphKeep(label);
   if(ObjectFind(0,label)<0) ObjectCreate(0,label,OBJ_LABEL,0,0,0);
   ObjectSetInteger(0,label,OBJPROP_XDISTANCE,left+8);
   ObjectSetInteger(0,label,OBJPROP_YDISTANCE,y-8);
   ObjectSetInteger(0,label,OBJPROP_COLOR,clrWhite);
   ObjectSetInteger(0,label,OBJPROP_FONTSIZE,8);
   ObjectSetInteger(0,label,OBJPROP_SELECTABLE,false);
   ObjectSetString(0,label,OBJPROP_FONT,"Arial");
   ObjectSetString(0,label,OBJPROP_TEXT,caption);
   ObjectSetString(0,label,OBJPROP_TOOLTIP,caption+" | "+DoubleToString(price,_Digits));
}
void GraphZone(string key,double entry,double exit,color fill)
{
   if(!InpShowRiskZones) return;
   if(entry<=0 || exit<=0 || entry==exit) return;
   datetime bar=iTime(_Symbol,_Period,0);
   int seconds=PeriodSeconds(_Period);
   if(bar<=0 || seconds<=0) return;
   string n=Name("chart_"+key+"_zone"); GraphKeep(n);
   datetime start=bar-(datetime)(seconds*18),end=bar+(datetime)(seconds*8);
   if(ObjectFind(0,n)<0) ObjectCreate(0,n,OBJ_RECTANGLE,0,start,entry,end,exit);
   ObjectMove(0,n,0,start,entry); ObjectMove(0,n,1,end,exit);
   ObjectSetInteger(0,n,OBJPROP_COLOR,fill);
   ObjectSetInteger(0,n,OBJPROP_FILL,true);
   ObjectSetInteger(0,n,OBJPROP_BACK,true);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false);
   ObjectSetString(0,n,OBJPROP_TOOLTIP,"Faixa entre entrada e protecao/alvo. Valores estimados sem custos.");
}
bool GraphProfit(bool buy,double volume,double entry,double exit,double &amount)
{
   return exit>0 && volume>0 && OrderCalcProfit(buy?ORDER_TYPE_BUY:ORDER_TYPE_SELL,_Symbol,volume,entry,exit,amount);
}
void GraphTrade(string key,string reference,bool buy,double volume,double entry,double sl,double tp,
                bool position,bool preview,double floating=0)
{
   string currency=AccountInfoString(ACCOUNT_CURRENCY);
   if(currency=="USD") currency="US$";
   string tag=preview?"PREVIA ":"";
   string entry_label=tag+(position?"ENTRADA ":(preview?"ENTRADA ":"PENDENTE "))+reference+
                      StringFormat(" | %.4f lote",volume);
   if(position) entry_label+=" | "+MoneySigned(floating,currency);
   bool light=ChartIsLight();
   GraphZone(key+"_tp",entry,tp,light?C'205,232,216':C'15,43,34');
   GraphZone(key+"_sl",entry,sl,light?C'245,212,217':C'44,24,33');
   GraphLine(key+"_entry",entry,entry_label,light?C'28,100,160':clrLightSkyBlue,C'32,95,146',preview);
   double amount=0;
   if(GraphProfit(buy,volume,entry,tp,amount))
      GraphLine(key+"_tp",tp,tag+"ALVO "+reference+" | "+MoneySigned(amount,currency)+
                StringFormat(" | %.1f pontos",MathAbs(tp-entry)/_Point),light?C'20,125,75':clrMediumSeaGreen,C'22,119,79',preview);
   if(GraphProfit(buy,volume,entry,sl,amount))
      GraphLine(key+"_sl",sl,tag+"STOP "+reference+" | "+MoneySigned(amount,currency)+
                StringFormat(" | %.1f pontos",MathAbs(sl-entry)/_Point),light?C'190,40,60':clrSalmon,C'158,51,69',preview);
}
void RefreshGraph()
{
   if(chart_mouse_down || graph_drag_object!="") return;
   ArrayResize(graph_seen,0);
   ArrayResize(graph_label_y,0);
   ArrayResize(graph_edit_names,0); ArrayResize(graph_edit_prices,0);
   ArrayResize(graph_edit_badge_y,0);
   if(!InpChartTradeLines || !graph_visible)
   { graph_preview_valid=false; GraphDeleteStale(); return; }
   graph_preview_valid=false;
   int tracked=0;
   for(int i=0;i<PositionsTotal();i++)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || PositionGetString(POSITION_SYMBOL)!=_Symbol || !SelectedPositionInScope()) continue;
      bool buy=(ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE)==POSITION_TYPE_BUY;
      GraphTrade("pos_"+(string)ticket,"#"+(string)ticket,buy,PositionGetDouble(POSITION_VOLUME),
                 PositionGetDouble(POSITION_PRICE_OPEN),PositionGetDouble(POSITION_SL),PositionGetDouble(POSITION_TP),
                 true,false,PositionGetDouble(POSITION_PROFIT)+PositionGetDouble(POSITION_SWAP));
      tracked++;
   }
   for(int i=0;i<OrdersTotal();i++)
   {
      ulong ticket=OrderGetTicket(i);
      if(ticket==0 || OrderGetString(ORDER_SYMBOL)!=_Symbol || !SelectedOrderInScope()) continue;
      ENUM_ORDER_TYPE kind=(ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE);
      if(kind!=ORDER_TYPE_BUY_LIMIT && kind!=ORDER_TYPE_SELL_LIMIT &&
         kind!=ORDER_TYPE_BUY_STOP && kind!=ORDER_TYPE_SELL_STOP &&
         kind!=ORDER_TYPE_BUY_STOP_LIMIT && kind!=ORDER_TYPE_SELL_STOP_LIMIT) continue;
      bool buy=kind==ORDER_TYPE_BUY_LIMIT || kind==ORDER_TYPE_BUY_STOP || kind==ORDER_TYPE_BUY_STOP_LIMIT;
      // A stop-limit's executable entry is its limit price, not its trigger.
      double entry=(kind==ORDER_TYPE_BUY_STOP_LIMIT || kind==ORDER_TYPE_SELL_STOP_LIMIT)?
                   OrderGetDouble(ORDER_PRICE_STOPLIMIT):OrderGetDouble(ORDER_PRICE_OPEN);
      GraphTrade("ord_"+(string)ticket,"#"+(string)ticket,buy,OrderGetDouble(ORDER_VOLUME_CURRENT),entry,
                 OrderGetDouble(ORDER_SL),OrderGetDouble(ORDER_TP),false,false);
      tracked++;
   }
   if(tracked==0 && InpCopyRole!=COPY_FOLLOWER)
   {
      QuotePlan p; string why;
      if(PreviewPlan(p,why))
      {
         GraphTrade("preview","",p.buy,p.volume,p.entry,p.sl,p.tp,false,true);
         graph_preview=p; graph_preview_valid=true;
         graph_preview_sl_seen=p.sl; graph_preview_tp_seen=p.tp;
         ObjectDelete(0,Name("stopline")); // the draggable preview stop is now the only stop control
      }
   }
   GraphDeleteStale();
}
#include "CopyLocal.mqh"
void PanelVisibility()
{
   for(int i=0;i<ArraySize(panel_keys);i++)
   {
      string key=panel_keys[i];
      bool header=(key=="title" || key=="collapse" || key=="headerpnl");
      bool tabs=(key=="tab_operate" || key=="tab_rules" || key=="tab_copy");
      bool strip=(StringFind(key,"strip_")==0);
      bool copy_control=StringFind(key,"copy_")==0;
      bool rule_control=StringFind(key,"rule_")==0;
      bool on_tab=copy_control?panel_copy_tab:(rule_control?panel_rules_tab:(!panel_copy_tab && !panel_rules_tab));
      bool entry_control=(key=="buy" || key=="sell" || key=="buylimit" || key=="selllimit" || key=="buystop" || key=="sellstop");
      bool visible=header || (!panel_collapsed && (tabs || strip || on_tab));
      if(InpCopyRole==COPY_FOLLOWER && entry_control) visible=false;
      ObjectSetInteger(0,Name(key),OBJPROP_TIMEFRAMES,visible?OBJ_ALL_PERIODS:OBJ_NO_PERIODS);
      if(!visible && (ENUM_OBJECT)ObjectGetInteger(0,Name(key),OBJPROP_TYPE)==OBJ_BUTTON)
         ObjectSetInteger(0,Name(key),OBJPROP_STATE,false);
   }
   bool operate_tab=!panel_copy_tab && !panel_rules_tab;
   ObjectSetInteger(0,Name("tab_operate"),OBJPROP_BGCOLOR,operate_tab?UI_ACCENT:UI_NEUTRAL);
   ObjectSetInteger(0,Name("tab_operate"),OBJPROP_COLOR,operate_tab?clrWhite:UI_INK);
   ObjectSetInteger(0,Name("tab_rules"),OBJPROP_BGCOLOR,panel_rules_tab?UI_ACCENT:UI_NEUTRAL);
   ObjectSetInteger(0,Name("tab_rules"),OBJPROP_COLOR,panel_rules_tab?clrWhite:UI_INK);
   ObjectSetInteger(0,Name("tab_copy"),OBJPROP_BGCOLOR,panel_copy_tab?UI_ACCENT:UI_NEUTRAL);
   ObjectSetInteger(0,Name("tab_copy"),OBJPROP_COLOR,panel_copy_tab?clrWhite:UI_INK);
}
void CopyPanelRefresh()
{
   string role=InpCopyRole==COPY_LEADER?"LIDER":(InpCopyRole==COPY_FOLLOWER?"SEGUIDOR":"DESLIGADO");
   SetText("copy_role","Modo: "+role+" | "+AccountInfoString(ACCOUNT_CURRENCY));
   SetText("copy_group","Grupo: "+InpCopyGroup);
   SetText("copy_account",StringFormat("Esta conta: %I64d",AccountInfoInteger(ACCOUNT_LOGIN)));
   string origin=InpCopyRole==COPY_LEADER?(string)AccountInfoInteger(ACCOUNT_LOGIN):(string)InpCopyLeaderLogin;
   SetText("copy_source","Lider: "+origin);
   ObjectSetString(0,Name("copy_source"),OBJPROP_TOOLTIP,InpCopyRole==COPY_LEADER?AccountInfoString(ACCOUNT_SERVER):InpCopyLeaderServer);
   SetText("copy_risk",InpCopyRole==COPY_FOLLOWER?StringFormat("Risco por nova copia: US$ %.2f",InpCopyRiskUSD):"Lider usa o risco definido na aba OPERAR.");
   SetText("copy_daily",StringSubstr(daily_message,0,46));
   ObjectSetString(0,Name("copy_daily"),OBJPROP_TOOLTIP,daily_message);
   SetText("copy_state",StringSubstr(copy_message,0,46));
   ObjectSetString(0,Name("copy_state"),OBJPROP_TOOLTIP,copy_message);
   SetText("copy_toggle",copy_paused?"ATIVAR NOVAS COPIAS":"PAUSAR NOVAS COPIAS");
}
void RulesPanelRefresh(string scope,int open_count)
{
   bool stored=GlobalVariableCheck(DailyKey("day"));
   double profit=InpDailyProfitUSD>0?InpDailyProfitUSD:(stored?DailyGet("profit"):0);
   double loss=InpDailyLossUSD>0?InpDailyLossUSD:(stored?DailyGet("loss"):0);
   bool flatten=stored?(DailyGet("flatten")>0):InpDailyFlattenAccount;
   SetText("rule_daily",StringSubstr(daily_message,0,46));
   ObjectSetString(0,Name("rule_daily"),OBJPROP_TOOLTIP,daily_message+"\n"+daily_clock_hint);
   ObjectSetInteger(0,Name("rule_daily"),OBJPROP_COLOR,(daily_locked || daily_error)?UI_ERROR:UI_WARNING);
   SetText("rule_limits","Meta: "+(profit>0?StringFormat("US$ %.2f",profit):"sem meta")+" | Stop: "+(loss>0?StringFormat("US$ %.2f",loss):"sem stop"));
   SetText("rule_flatten","Ao travar: "+(flatten?"fecha a conta inteira":"so bloqueia novas entradas"));
   string trades=InpMaxTradesPerDay>0?StringFormat("Trades %d/%d",TradesToday(),InpMaxTradesPerDay):"Trades: sem limite";
   string opens=InpMaxOpenPositions>0?StringFormat("Abertas %d/%d",open_count,InpMaxOpenPositions):"Abertas: sem limite";
   SetText("rule_trades",trades+" | "+opens);
   if(InpPauseMinutes<=0) SetText("rule_pause","Pausa apos stop: desligada");
   else if(PauseActive()) SetText("rule_pause",StringFormat("Pausa ATIVA: faltam %d min",PauseMinutesLeft()));
   else SetText("rule_pause",StringFormat("Pausa %d min apos %d stop(s) | seq. %d",InpPauseMinutes,InpPauseAfterStops,stop_streak));
   ObjectSetInteger(0,Name("rule_pause"),OBJPROP_COLOR,PauseActive()?UI_ERROR:UI_MUTED);
   if(InpNewsBlockMinutes<=0) SetText("rule_news","Noticias: desligado");
   else if(news_unavailable) SetText("rule_news","Noticias: calendario indisponivel (filtro INATIVO)");
   else if(news_blocked) SetText("rule_news","Noticia: "+StringSubstr(news_name,0,34));
   else SetText("rule_news",StringFormat("Noticias: +-%d min (impacto %s)",InpNewsBlockMinutes,InpNewsMinImportance>=3?"alto":"medio+"));
   ObjectSetInteger(0,Name("rule_news"),OBJPROP_COLOR,(news_unavailable || news_blocked)?UI_WARNING:UI_MUTED);
   SetText("rule_close",close_all_minutes<0?"Fechar tudo: desligado":StringFormat("Fechar tudo as %s (servidor)%s",InpCloseAllTime,CloseAllWindow()?" - ATIVO":""));
   SetText("rule_spread",(InpMaxSpreadPoints>0?StringFormat("Spread max: %d pts",InpMaxSpreadPoints):"Spread max: sem filtro")+StringFormat(" | Desvio max: %u pts",InpDeviationPoints));
   SetText("rule_comm",StringFormat("Comissao/lote: US$ %.2f | Reserva de margem: %.0f%%",InpCommissionPerLotUSD,InpFreeMarginReservePercent));
   SetText("rule_riskcap",InpMaxRiskPercent>0?StringFormat("Risco em %%: teto de %.2f%% do saldo",InpMaxRiskPercent):"Risco em %: sem teto");
   SetText("rule_be",StringFormat("BE: entrada + %d pts | BE auto: ",InpBEOffsetPoints)+(InpAutoBEMultipleR>0?StringFormat("%.2fR",InpAutoBEMultipleR):"desligado"));
   SetText("rule_partial",StringFormat("Botao PARCIAL: %.0f%% do volume",InpPartialClosePercent));
   SetText("rule_scope","Acoes em: "+scope);
   string alerts=(InpAlertPopup?"janela ":"")+(InpAlertSound?"som ":"")+(InpAlertPush?"celular":"");
   if(alerts=="") alerts="desligados";
   SetText("rule_alerts","Alertas: "+alerts+"| Diario CSV: "+(InpJournalCSV?"ligado":"desligado"));
   SetText("rule_hotkeys",InpHotkeys?"Atalhos: Shift+B compra, Shift+S vende (2x)":"Atalhos de teclado: desligados");
}
void Refresh()
{
   string currency=AccountInfoString(ACCOUNT_CURRENCY);
   SetText("title","BOLETA | "+StringSubstr(_Symbol,0,10));
   SetText("account",StringFormat("Conta %I64d | %s",AccountInfoInteger(ACCOUNT_LOGIN),currency));
   SetText("balance",StringFormat("Saldo %.2f | Livre %.2f",AccountInfoDouble(ACCOUNT_BALANCE),AccountInfoDouble(ACCOUNT_MARGIN_FREE)));
   ObjectSetString(0,Name("balance"),OBJPROP_TOOLTIP,StringFormat("Patrimonio %.2f | Margem usada %.2f | Nivel %.1f%%",AccountInfoDouble(ACCOUNT_EQUITY),AccountInfoDouble(ACCOUNT_MARGIN),AccountInfoDouble(ACCOUNT_MARGIN_LEVEL)));
   QuotePlan p; string why;
   if(PreviewPlan(p,why))
   {
      SetText("riskref",StringFormat("Stop: US$ %.2f | %.1f pontos",p.loss,MathAbs(p.entry-p.sl)/_Point));
      double rr=p.loss>0?p.reward/p.loss:0;
      SetText("targetref",StringFormat("Alvo: US$ %.2f | %.1f pontos | R/R 1:%.1f",p.reward,MathAbs(p.tp-p.entry)/_Point,rr));
      ObjectSetInteger(0,Name("targetref"),OBJPROP_COLOR,(rr>0 && rr<1.0)?UI_WARNING:UI_MUTED);
      SetText("preview",StringFormat("%s | lote %.4f | margem $%.2f",OrderCaption(p.type),p.volume,p.margin));
   }
   else
   {
      SetText("riskref","Defina o preco do stop ou arraste a linha.");
      SetText("targetref",StringSubstr(why,0,56));
      ObjectSetInteger(0,Name("targetref"),OBJPROP_COLOR,UI_MUTED);
      SetText("preview","Risco e alvo em USD; pontos como referencia.");
   }
   int positions=0,orders=0;
   double floating=0;
   for(int i=0;i<PositionsTotal();i++)
      if(PositionGetTicket(i)>0 && SelectedPositionInScope())
      { positions++; floating+=PositionGetDouble(POSITION_PROFIT)+PositionGetDouble(POSITION_SWAP); }
   string money=MoneySigned(floating,currency=="USD"?"US$":currency);
   for(int i=0;i<OrdersTotal();i++) if(OrderGetTicket(i)>0 && SelectedOrderInScope()) orders++;
   string scope=InpScope==SCOPE_MAGIC?"EA (todos os ativos)":(InpScope==SCOPE_SYMBOL?"ativo atual (todos os magics)":"CONTA INTEIRA");
   bool day_tracked=GlobalVariableCheck(DailyKey("day"));
   color open_color=floating<0?UI_ERROR:(floating>0?UI_PROFIT:UI_MUTED);
   color day_color=daily_result<0?UI_ERROR:(daily_result>0?UI_PROFIT:UI_MUTED);
   // Faixa de status (todas as abas)
   SetText("strip_day",day_tracked?"Dia: "+Signed2(daily_result):"Dia: sem trava");
   SetText("strip_open","Aberto: "+Signed2(floating));
   NewsRefresh();
   int open_count=positions+orders;
   bool open_full=InpMaxOpenPositions>0 && open_count>=InpMaxOpenPositions;
   SetText("strip_pos",InpMaxOpenPositions>0?StringFormat("Abertas %d/%d",open_count,InpMaxOpenPositions):StringFormat("Pos %d | Pend %d",positions,orders));
   int trades_now=InpMaxTradesPerDay>0?TradesToday():0;
   string lock_text="Trava: off"; color lock_color=UI_MUTED;
   if(daily_locked) { lock_text="Trava: ATIVA"; lock_color=UI_ERROR; }
   else if(daily_error) { lock_text="Trava: erro"; lock_color=UI_ERROR; }
   else if(PauseActive()) { lock_text=StringFormat("Pausa: %d min",PauseMinutesLeft()); lock_color=UI_WARNING; }
   else if(news_blocked) { lock_text="Noticia: bloqueado"; lock_color=UI_WARNING; }
   else if(CloseAllWindow()) { lock_text="Fechado "+InpCloseAllTime; lock_color=UI_WARNING; }
   else if(InpMaxTradesPerDay>0) { lock_text=StringFormat("Trades %d/%d",trades_now,InpMaxTradesPerDay); lock_color=trades_now>=InpMaxTradesPerDay?UI_ERROR:UI_INK; }
   else if(day_tracked) { lock_text="Trava: ok"; lock_color=UI_PROFIT; }
   SetText("strip_lock",lock_text);
   SetText("risklabel",risk_percent?"RISCO % SALDO":"RISCO US$");
   SetText("riskmode",risk_percent?"%":"US$");
   ObjectSetInteger(0,Name("strip_day"),OBJPROP_COLOR,day_tracked?day_color:UI_MUTED);
   ObjectSetInteger(0,Name("strip_open"),OBJPROP_COLOR,open_color);
   ObjectSetInteger(0,Name("strip_pos"),OBJPROP_COLOR,open_full?UI_ERROR:UI_INK);
   ObjectSetInteger(0,Name("strip_lock"),OBJPROP_COLOR,lock_color);
   ObjectSetString(0,Name("strip_lock"),OBJPROP_TOOLTIP,daily_message+"\n"+daily_clock_hint+(news_blocked?"\nNoticia: "+news_name:""));
   ObjectSetString(0,Name("strip_open"),OBJPROP_TOOLTIP,"Resultado em aberto no escopo selecionado: "+money);
   ObjectSetString(0,Name("strip_pos"),OBJPROP_TOOLTIP,StringFormat("%s | %d posicoes | %d pendentes",scope,positions,orders));
   // Barra recolhida: resumo curto
   SetText("headerpnl",day_tracked?"Dia "+Signed2(daily_result)+" | Aberto "+Signed2(floating):"Aberto "+Signed2(floating));
   ObjectSetInteger(0,Name("headerpnl"),OBJPROP_COLOR,(daily_locked || daily_error)?UI_ERROR:open_color);
   ObjectSetString(0,Name("headerpnl"),OBJPROP_TOOLTIP,"Resultado em aberto no escopo selecionado: "+money);
   RulesPanelRefresh(scope,open_count);
   if(armed!="" && GetTickCount64()>=armed_until) { armed=""; Status("Confirmacao expirada. Nenhuma acao executada."); }
   CopyPanelRefresh();
   RefreshGraph();
   SetText("markstop",graph_visible && GraphHasDrawings()?"OCULTAR STOP/ALVO":"MOSTRAR STOP/ALVO");
   ChartRedraw();
}
#include "ApexBridge.mqh"
int OnInit()
{
   // Rebuild from absolute coordinates; never accumulate Y offsets across reinitializations.
   ArrayResize(panel_keys,0);
   panel_collapsed=false;

   if(MQLInfoInteger(MQL_TESTER) && !MQLInfoInteger(MQL_VISUAL_MODE))
   { Print("Boleta manual: habilite o modo visual no Testador; otimizacao e teste sem visualizacao nao sao suportados."); return INIT_FAILED; }
   if(InpMagic==0 || InpBEOffsetPoints<0 || InpFreeMarginReservePercent<0 || InpFreeMarginReservePercent>=100 ||
      InpDailyProfitUSD<0 || InpDailyLossUSD<0 || InpDailyResetHour<0 || InpDailyResetHour>23 ||
      InpDailyResetMinute<0 || InpDailyResetMinute>59 || InpInitialRiskUSD<=0 || InpInitialTargetUSD<=0 ||
      InpInitialStopPrice<0 || InpInitialEntryPrice<0 || InpMaxSpreadPoints<0 || InpCommissionPerLotUSD<0 ||
      InpMaxTradesPerDay<0 || InpMaxOpenPositions<0 || InpPauseMinutes<0 || InpPauseAfterStops<1 ||
      InpAutoBEMultipleR<0 || InpPartialClosePercent<=0 || InpPartialClosePercent>=100 ||
      InpMaxRiskPercent<0 || InpMaxRiskPercent>100 ||
      InpNewsBlockMinutes<0 || InpNewsMinImportance<1 || InpNewsMinImportance>3)
      return INIT_PARAMETERS_INCORRECT;
   close_all_minutes=-1;
   if(InpCloseAllTime!="" && !ParseClockTime(InpCloseAllTime,close_all_minutes))
   { Print("InpCloseAllTime invalido: use HH:MM, por exemplo 17:50"); return INIT_PARAMETERS_INCORRECT; }
   // 2.13: o copiador nao tira mais a boleta do grafico. Ao trocar de conta (ex.: mesa em USD -> demo em AUD),
   // o MT5 reinicia a EA; se o copy nao serve nesta conta, ele desliga so aqui e a boleta continua.
   copy_init_failed=false;
   if(!CopyInit())
   {
      copy_init_failed=true;
      if(StringFind(copy_message,"desligado nesta conta")<0)
         copy_message="Copy desligado nesta conta (moeda/hedging/parametros). Veja a aba Experts.";
      PrintFormat("BoletaRisco: copy desligado na conta %I64d (%s, %s). A boleta continua ativa.",
                  AccountInfoInteger(ACCOUNT_LOGIN),AccountInfoString(ACCOUNT_SERVER),AccountInfoString(ACCOUNT_CURRENCY));
   }
   if(!ApexInit()) return INIT_PARAMETERS_INCORRECT;
   trade.SetExpertMagicNumber(InpCopyRole==COPY_FOLLOWER?InpCopyMagic:InpMagic);
   trade.SetDeviationInPoints(InpDeviationPoints);
   trade.SetAsyncMode(false);
   chart_old_shift=(bool)ChartGetInteger(0,CHART_SHIFT);
   chart_old_shift_size=ChartGetDouble(0,CHART_SHIFT_SIZE);
   chart_old_mouse_move=(bool)ChartGetInteger(0,CHART_EVENT_MOUSE_MOVE);
   chart_old_trade_levels=(bool)ChartGetInteger(0,CHART_SHOW_TRADE_LEVELS);
   chart_layout_saved=true;
   ChartSetInteger(0,CHART_EVENT_MOUSE_MOVE,true);
   ApplyChartLayout();
   string n=Name("background");
   ObjectCreate(0,n,OBJ_RECTANGLE_LABEL,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,12);
   ObjectSetInteger(0,n,OBJPROP_YDISTANCE,20);
   ObjectSetInteger(0,n,OBJPROP_XSIZE,320);
   ObjectSetInteger(0,n,OBJPROP_YSIZE,PANEL_H);
   ObjectSetInteger(0,n,OBJPROP_BGCOLOR,UI_BG);
   ObjectSetInteger(0,n,OBJPROP_COLOR,UI_BORDER);
   ObjectSetInteger(0,n,OBJPROP_BACK,false);
   ObjectSetInteger(0,n,OBJPROP_BORDER_TYPE,BORDER_FLAT);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false);
   ObjectSetInteger(0,n,OBJPROP_ZORDER,0);
   Label("title","BOLETA",24,31,clrLightSkyBlue,10);
   Label("headerpnl","",150,34,clrLightGray,8);
   Button("collapse","-",300,27,24,clrDarkSlateGray);
   Button("tab_operate","OPERAR",24,56,94,clrDarkSlateGray);
   Button("tab_rules","REGRAS",123,56,94,clrSteelBlue);
   Button("tab_copy","COPIADOR",222,56,94,clrSteelBlue);
   // Faixa de status: visivel em todas as abas
   Box("strip_bg",24,86,292,38);
   Label("strip_day","",32,91,clrLightGray,8);
   Label("strip_open","",176,91,clrLightGray,8);
   Label("strip_pos","",32,107,clrLightGray,8);
   Label("strip_lock","",176,107,clrLightGray,8);
   // Aba OPERAR
   Label("account","",24,134,clrLightGray,8);
   Label("balance","",130,134,clrLightGray,8);
   Label("risklabel","RISCO US$",24,152,clrLightGray,8);
   Button("riskmode","US$",104,149,46,clrDarkSlateGray,16);
   ObjectSetString(0,Name("riskmode"),OBJPROP_TOOLTIP,"Alterna o campo de risco entre US$ e % do saldo. O valor e convertido para manter o mesmo risco.");
   Label("targetlabel","ALVO US$",174,152,clrLightGray,8);
   Edit("risk","50.00",166,24,142); Edit("target","100.00",166,174,142);
   Label("stoplabel","Stop - preco",24,196,clrLightGray,8);
   Label("entrylabel","Entrada pendente",174,196,clrLightGray,8);
   Edit("stop","0",210,24,142); Edit("entry","0",210,174,142);
   Label("riskref","",24,240,clrLightGray,8);
   Label("targetref","",24,254,clrLightGray,8);
   Label("preview","",24,268,clrLightGray,8);
   Button("markstop","MOSTRAR STOP/ALVO",24,288,292,clrDarkSlateGray);
   Button("buy","COMPRAR MKT",24,320,142,clrSeaGreen,32);
   Button("sell","VENDER MKT",174,320,142,clrFireBrick,32);
   if(InpHotkeys)
   {
      ObjectSetString(0,Name("buy"),OBJPROP_TOOLTIP,"Atalho: Shift+B (aperte duas vezes para confirmar).");
      ObjectSetString(0,Name("sell"),OBJPROP_TOOLTIP,"Atalho: Shift+S (aperte duas vezes para confirmar).");
   }
   Button("buylimit","BUY LIMIT",24,358,142,clrSeaGreen);
   Button("selllimit","SELL LIMIT",174,358,142,clrFireBrick);
   Button("buystop","BUY STOP",24,386,142,clrSeaGreen);
   Button("sellstop","SELL STOP",174,386,142,clrFireBrick);
   Label("manage_title","GERENCIAR POSICOES",24,418,clrLightGray,8);
   Button("be","BE",24,434,70,clrSteelBlue);
   Button("partial",StringFormat("PARC %.0f%%",InpPartialClosePercent),98,434,70,clrDarkSlateGray);
   Button("close","ENCERRAR",172,434,70,clrDarkSlateGray);
   Button("cancel","CANCELAR",246,434,70,clrDarkSlateGray);
   ObjectSetString(0,Name("be"),OBJPROP_TOOLTIP,"Mover o stop para a entrada nas posicoes do escopo.");
   ObjectSetString(0,Name("partial"),OBJPROP_TOOLTIP,StringFormat("Fechar %.0f%% do volume de cada posicao do escopo. Clique duas vezes para confirmar.",InpPartialClosePercent));
   ObjectSetString(0,Name("close"),OBJPROP_TOOLTIP,"Encerrar posicoes do escopo. Clique duas vezes para confirmar.");
   ObjectSetString(0,Name("cancel"),OBJPROP_TOOLTIP,"Cancelar pendentes do escopo. Clique duas vezes para confirmar.");
   Label("status","",24,468,clrLightGreen,8);
   // Aba REGRAS (leitura: os valores vem dos parametros do EA, para nao serem afrouxados no impulso)
   Label("rule_h_daily","TRAVA DIARIA",24,136,clrGold,8);
   Label("rule_daily","",24,151,clrLightGray,8);
   Label("rule_limits","",24,166,clrLightGray,8);
   Label("rule_flatten","",24,181,clrLightGray,8);
   Label("rule_h_limits","LIMITES E HORARIOS",24,204,clrGold,8);
   Label("rule_trades","",24,219,clrLightGray,8);
   Label("rule_pause","",24,234,clrLightGray,8);
   Label("rule_news","",24,249,clrLightGray,8);
   Label("rule_close","",24,264,clrLightGray,8);
   Label("rule_h_entry","ENTRADAS",24,287,clrGold,8);
   Label("rule_spread","",24,302,clrLightGray,8);
   Label("rule_comm","",24,317,clrLightGray,8);
   Label("rule_riskcap","",24,332,clrLightGray,8);
   Label("rule_h_pos","POSICOES",24,355,clrGold,8);
   Label("rule_be","",24,370,clrLightGray,8);
   Label("rule_partial","",24,385,clrLightGray,8);
   Label("rule_scope","",24,400,clrLightGray,8);
   Label("rule_h_tools","FERRAMENTAS",24,423,clrGold,8);
   Label("rule_alerts","",24,438,clrLightGray,8);
   Label("rule_hotkeys","",24,453,clrLightGray,8);
   // Aba COPIADOR
   Label("copy_role","",24,136,clrLightSkyBlue,11);
   Label("copy_group","",24,162,clrLightGray,9);
   Label("copy_account","",24,182,clrLightGray,9);
   Label("copy_source","",24,202,clrLightGray,9);
   Label("copy_risk","",24,228,clrWhite,9);
   Label("copy_daily","",24,250,clrGold,8);
   Label("copy_state","",24,274,clrLightGreen,8);
   Button("copy_toggle","ATIVAR NOVAS COPIAS",24,298,292,clrSteelBlue);
   Label("copy_hint1","Mesmo EA: escolha o modo nos parametros.",24,340,clrLightGray,8);
   Label("copy_hint2","1 MT5 por conta, no mesmo PC/VPS.",24,358,clrLightGray,8);
   Label("copy_hint3","Primeira conexao ignora operacoes antigas.",24,376,clrLightGray,8);
   Label("copy_hint4","Pausar bloqueia novas copias; saidas continuam.",24,394,clrLightGray,8);
   Label("copy_hint5","Copy local: risco definido em cada conta.",24,418,clrGold,8);
   panel_copy_tab=InpCopyRole!=COPY_OFF;
   panel_rules_tab=false;
   if(GlobalVariableCheck(StateKey("tab")))
   {
      int saved_tab=(int)GlobalVariableGet(StateKey("tab")); // 0 operar, 1 regras, 2 copiador
      panel_rules_tab=(saved_tab==1);
      panel_copy_tab=(saved_tab==2 && InpCopyRole!=COPY_OFF);
   }
   PanelVisibility();
   PauseLoad();
   risk_percent=InpRiskPercentMode;
   double v_risk=InpInitialRiskUSD,v_target=InpInitialTargetUSD,v_stop=InpInitialStopPrice,v_entry=InpInitialEntryPrice;
   // Troca de timeframe/ativo reinicia o EA: reaplica os campos digitados (so quando foi essa a causa do reinicio).
   if(GlobalVariableCheck(StateKey("restore")) && GlobalVariableGet(StateKey("restore"))>0)
   {
      GlobalVariableSet(StateKey("restore"),0);
      if(GlobalVariableCheck(StateKey("riskpct"))) risk_percent=GlobalVariableGet(StateKey("riskpct"))>0;
      if(GlobalVariableCheck(StateKey("risk")) && GlobalVariableGet(StateKey("risk"))>0) v_risk=GlobalVariableGet(StateKey("risk"));
      if(GlobalVariableCheck(StateKey("target")) && GlobalVariableGet(StateKey("target"))>0) v_target=GlobalVariableGet(StateKey("target"));
      if(GlobalVariableCheck(StateKey("sym")) && (uint)GlobalVariableGet(StateKey("sym"))==StableHash(_Symbol))
      {
         if(GlobalVariableCheck(StateKey("stop"))) v_stop=GlobalVariableGet(StateKey("stop"));
         if(GlobalVariableCheck(StateKey("entry"))) v_entry=GlobalVariableGet(StateKey("entry"));
      }
   }
   SetText("risk",DoubleToString(v_risk,2));
   SetText("target",DoubleToString(v_target,2));
   SetText("stop",DoubleToString(v_stop,_Digits));
   SetText("entry",DoubleToString(v_entry,_Digits));
   tester_stop_snapshot=v_stop;
   SyncStopLine();
   Status(InpApexBridge?"v2.15 pronta. Ponte Apex ligada.":"v2.15 pronta. Clique em MOSTRAR STOP/ALVO.");
   // Troca de timeframe reinicia o EA: reaplica o painel recolhido, se estava assim.
   if(GlobalVariableCheck(StateKey("collapsed")) && GlobalVariableGet(StateKey("collapsed"))>0) TogglePanel();
   if(!EventSetMillisecondTimer(100))
   { PrintFormat("BoletaRisco: falha ao criar temporizador (%d).",GetLastError()); return INIT_FAILED; }
   DailyGuard(); last_daily_scan=GetTickCount64();
   prev_daily_locked=daily_locked; // nao alertar de novo uma trava que ja existia ao anexar
   Refresh();
   PermissionDiagnostic(true);
   return INIT_SUCCEEDED;
}
void SavePanelFields()
{
   double v=0;
   StateSave("restore",1);
   StateSave("riskpct",risk_percent?1:0);
   if(Number("risk",v)) StateSave("risk",v);
   if(Number("target",v)) StateSave("target",v);
   StateSave("sym",(double)StableHash(_Symbol));
   StateSave("stop",Number("stop",v)?v:0);
   StateSave("entry",Number("entry",v)?v:0);
}
void OnTradeTransaction(const MqlTradeTransaction &trans,const MqlTradeRequest &request,const MqlTradeResult &result)
{
   if(trans.type!=TRADE_TRANSACTION_DEAL_ADD) return;
   ulong deal=trans.deal;
   if(deal==0 || !HistoryDealSelect(deal)) return;
   if((ENUM_DEAL_ENTRY)HistoryDealGetInteger(deal,DEAL_ENTRY)!=DEAL_ENTRY_OUT) return;
   string symbol=HistoryDealGetString(deal,DEAL_SYMBOL);
   if(!AllowedScope(symbol,(ulong)HistoryDealGetInteger(deal,DEAL_MAGIC))) return;
   ENUM_DEAL_REASON reason=(ENUM_DEAL_REASON)HistoryDealGetInteger(deal,DEAL_REASON);
   bool by_stop=(reason==DEAL_REASON_SL);
   double net=HistoryDealGetDouble(deal,DEAL_PROFIT)+HistoryDealGetDouble(deal,DEAL_COMMISSION)+HistoryDealGetDouble(deal,DEAL_SWAP);
   ENUM_DEAL_TYPE kind=(ENUM_DEAL_TYPE)HistoryDealGetInteger(deal,DEAL_TYPE);
   // O deal de saida tem lado oposto ao da posicao: SELL fecha uma COMPRA.
   Journal("FECHAMENTO",symbol,kind==DEAL_TYPE_SELL?"COMPRA":"VENDA",0,HistoryDealGetDouble(deal,DEAL_VOLUME),
           HistoryDealGetDouble(deal,DEAL_PRICE),0,0,0,0,0,(ulong)HistoryDealGetInteger(deal,DEAL_POSITION_ID),net,DealReasonText(reason));
   if(InpPauseMinutes<=0 || InpCopyRole==COPY_FOLLOWER) return;
   stop_streak=NextStopStreak(stop_streak,by_stop,net);
   if(stop_streak>=InpPauseAfterStops)
   {
      pause_until=TimeCurrent()+InpPauseMinutes*60;
      stop_streak=0;
      string msg=StringFormat("Pausa apos stops: novas entradas bloqueadas por %d min.",InpPauseMinutes);
      Status(msg,true);
      AlertEvent(msg);
      JournalNote("PAUSA",msg);
   }
   PauseSave();
}
void OnDeinit(const int reason)
{
   // Registro do motivo (6 = troca de conta): ajuda a entender quando a boleta sai do grafico.
   PrintFormat("BoletaRisco: saindo de %s (motivo %d) na conta %I64d.",_Symbol,reason,AccountInfoInteger(ACCOUNT_LOGIN));
   if(reason==REASON_CHARTCHANGE) SavePanelFields();
   CopyDeinit();
   ApexDeinit();
   EventKillTimer(); ObjectsDeleteAll(0,prefix); ChartRedraw();
   if(chart_layout_saved)
   {
      ChartSetInteger(0,CHART_SHIFT,chart_old_shift);
      ChartSetDouble(0,CHART_SHIFT_SIZE,chart_old_shift_size);
      ChartSetInteger(0,CHART_EVENT_MOUSE_MOVE,chart_old_mouse_move);
      ChartSetInteger(0,CHART_SHOW_TRADE_LEVELS,chart_old_trade_levels);
   }
}
ulong timer_full_tick=0;
void OnTimer()
{
   // Pedidos do Apex a cada 100 ms (execucao mais rapida); o resto do painel segue a cada 250 ms.
   if(!busy) ApexPoll();
   if(GetTickCount64()-timer_full_tick<250) return;
   timer_full_tick=GetTickCount64();
   PermissionDiagnostic();
   if(MQLInfoInteger(MQL_TESTER) || GetTickCount64()-last_daily_scan>=1000)
   { DailyGuard(); last_daily_scan=GetTickCount64(); }
   CopyCycle();
   if(!busy) AutoBreakEven();
   if(!busy) CloseAllTick();
   AlertEdges();
   PollVisualTester();
   PollGraphDrags();
   Refresh();
}
void OnTick()
{
   // A second polling path for the visual tester; never opens a trade without a pressed button.
   if(MQLInfoInteger(MQL_TESTER) && MQLInfoInteger(MQL_VISUAL_MODE)) PollVisualTester();
}
void PollVisualTester()
{
   if(!MQLInfoInteger(MQL_TESTER) || !MQLInfoInteger(MQL_VISUAL_MODE) || busy) return;
   if(!tester_poll_logged)
   { Print("BoletaRisco v2.06: leitura dos botoes ativa no testador visual."); tester_poll_logged=true; }
   double stop=0;
   if(Number("stop",stop))
   {
      if(stop!=tester_stop_snapshot) SyncStopLine();
      else if(ObjectFind(0,Name("stopline"))>=0)
      {
         double moved=TickRound(ObjectGetDouble(0,Name("stopline"),OBJPROP_PRICE));
         if(moved!=stop) { stop=moved; SetText("stop",DoubleToString(stop,_Digits)); }
      }
      tester_stop_snapshot=stop;
   }
   PollGraphDrags();
   // Native object-click events are unavailable in the tester: read button states.
   string keys[]={"collapse","tab_operate","tab_copy","copy_toggle","markstop","buy","sell","buylimit","selllimit","buystop","sellstop","close","cancel","be","partial","riskmode","tab_rules"};
   for(int i=0;i<ArraySize(keys);i++)
      if((!panel_collapsed || keys[i]=="collapse") && ObjectGetInteger(0,Name(keys[i]),OBJPROP_TIMEFRAMES)!=OBJ_NO_PERIODS && ObjectGetInteger(0,Name(keys[i]),OBJPROP_STATE))
      {
         ObjectSetInteger(0,Name(keys[i]),OBJPROP_STATE,false);
         long event_lparam=0;
         double event_dparam=0;
         string event_name=Name(keys[i]);
         Print("BoletaRisco: botao detectado no testador: ",keys[i]);
         OnChartEvent(CHARTEVENT_OBJECT_CLICK,event_lparam,event_dparam,event_name);
         break; // one action per pass; no automatic retries of entry requests
      }
}
void OnChartEvent(const int id,const long &lparam,const double &dparam,const string &sparam)
{
   if(id==CHARTEVENT_MOUSE_MOVE)
   {
      bool was_down=chart_mouse_down;
      chart_mouse_down=((StringToInteger(sparam)&1)!=0);
      if(was_down && !chart_mouse_down) { PollGraphDrags(); Refresh(); }
      return;
   }
   if(id==CHARTEVENT_CHART_CHANGE) { ApplyChartLayout(); RefreshGraph(); ChartRedraw(); return; }
   if(id==CHARTEVENT_KEYDOWN)
   {
      if(!InpHotkeys || InpCopyRole==COPY_FOLLOWER || busy) return;
      if(TerminalInfoInteger(TERMINAL_KEYSTATE_SHIFT)>=0) return; // so com Shift pressionado
      int code=(int)lparam;
      if(code!=66 && code!=83) return; // B e S
      bool buy=(code==66);
      busy=true;
      if(TradingReady() && ConfirmKey(buy?"comprar a mercado (Shift+B)":"vender a mercado (Shift+S)"))
         SendEntry(buy?ORDER_TYPE_BUY:ORDER_TYPE_SELL);
      busy=false;
      Refresh(); ChartRedraw();
      return;
   }
   if(id==CHARTEVENT_OBJECT_DRAG && StringFind(sparam,Name("chart_"))==0)
   {
      chart_mouse_down=false; graph_drag_object="";
      string line=GraphDraggedLine(sparam);
      if(line!="") ApplyGraphDrag(line);
      Refresh(); return;
   }
   if(id==CHARTEVENT_OBJECT_DRAG && sparam==Name("stopline"))
   {
      armed="";
      SetText("stop",DoubleToString(TickRound(ObjectGetDouble(0,sparam,OBJPROP_PRICE)),_Digits));
      SyncStopLine();
      Refresh(); return;
   }
   if(id==CHARTEVENT_OBJECT_ENDEDIT)
   { armed=""; apex_fixed_lot=0; apex_no_tp=false; if(sparam==Name("stop")) SyncStopLine(); Refresh(); return; }
   if(id!=CHARTEVENT_OBJECT_CLICK || StringFind(sparam,prefix)!=0 || busy) return;
   string key=StringSubstr(sparam,StringLen(prefix));
   ObjectSetInteger(0,sparam,OBJPROP_STATE,false);
   if(key=="collapse") { TogglePanel(); Refresh(); return; }
   if(panel_collapsed) return;
   if(key=="tab_operate" || key=="tab_rules" || key=="tab_copy")
   {
      panel_copy_tab=key=="tab_copy"; panel_rules_tab=key=="tab_rules";
      StateSave("tab",panel_copy_tab?2:(panel_rules_tab?1:0));
      armed=""; PanelVisibility(); Refresh(); return;
   }
   bool click_copy=StringFind(key,"copy_")==0, click_rule=StringFind(key,"rule_")==0;
   if(click_copy && !panel_copy_tab) return;
   if(click_rule && !panel_rules_tab) return;
   if(!click_copy && !click_rule && (panel_copy_tab || panel_rules_tab)) return;
   if(key=="copy_toggle") { CopyToggle(); Refresh(); return; }
   if(key=="markstop")
   {
      ToggleTradeLines(); Refresh(); return;
   }
   if(key=="riskmode") { ToggleRiskMode(); Refresh(); return; }
   busy=true;
   if(key=="close" || key=="cancel" || key=="be" || key=="partial")
   {
      string action=key=="close"?"encerrar posicoes":(key=="cancel"?"cancelar pendentes":(key=="partial"?StringFormat("fechar %.0f%% das posicoes",InpPartialClosePercent):"aplicar BE"));
      if(TradingReady() && ConfirmBulk(action))
      {
         if(key=="close") ClosePositions();
         if(key=="cancel") CancelOrders();
         if(key=="be") BreakEven();
         if(key=="partial") ClosePartial();
      }
   }
   else
   {
      armed="";
      if(key=="buy") SendEntry(ORDER_TYPE_BUY);
      if(key=="sell") SendEntry(ORDER_TYPE_SELL);
      if(key=="buylimit") SendEntry(ORDER_TYPE_BUY_LIMIT);
      if(key=="selllimit") SendEntry(ORDER_TYPE_SELL_LIMIT);
      if(key=="buystop") SendEntry(ORDER_TYPE_BUY_STOP);
      if(key=="sellstop") SendEntry(ORDER_TYPE_SELL_STOP);
   }
   busy=false; Refresh();
}

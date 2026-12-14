// BoletaRisco 2.15 - ponte local com o Apex Terminal.
//
// O Apex NAO envia ordens sozinho: ele grava um pedido (intencao) em
// Terminal\Common\Files\ApexBridge\ e esta EA executa usando as MESMAS
// funcoes dos botoes do painel (SendEntry, ClosePositions, CancelOrders,
// BreakEven, ClosePartial). Trava diaria, pausa, noticias, spread, limites,
// margem e calculo de lote continuam valendo exatamente como no painel.
//
// Arquivos (texto ASCII, uma chave=valor por linha):
//   cmd_<login>_<ativo>.txt    gravado pelo Apex (substituicao atomica)
//   work_<login>_<ativo>.txt   pedido reservado por esta instancia
//   ack_<login>_<ativo>.txt    resposta desta EA
//   state_<login>_<ativo>.txt  estado publicado a cada 500 ms
//   lock_<login>_<ativo>.lck   impede duas instancias no mesmo ativo
//
// Seguranca:
//   - Desligada por padrao (InpApexBridge=false).
//   - Aceita DEMO, REAL e contas de mesa (InpApexDemoOnly=false). Para travar
//     em DEMO, use InpApexDemoOnly=true; logins em InpApexAllowedLogins
//     continuam liberados mesmo assim.
//   - Pedido com mais de InpApexMaxAgeSeconds e descartado sem executar.
//   - Cada pedido tem um id; o mesmo id nunca e executado duas vezes.
//   - O pedido e reservado (movido) e apagado ANTES da execucao: na duvida,
//     nao executa de novo.
//   - 2.12: pedidos do Apex lidos a cada 100 ms (antes 250 ms).
//   - 2.13: copiador incompativel com a conta nao tira mais a boleta do grafico.
//   - 2.14: OCULTAR STOP/ALVO mantem as linhas de negociacao do MT5 visiveis.
//   - 2.15: copy em indices: tolerancia de preco tambem por % da distancia ao stop; motivos claros.
//   - 2.11: calendario em cache + arquivo curto do "Atual" (EA nunca fica ocupada).
//   - 2.10: publica o calendario economico do MT5 (calendar_<login>.txt) para a tela
//     Noticias do Apex: de 1 dia atras ate 7 dias a frente, todas as moedas.
//   - 2.09: ordem em 1 clique pelo Apex: lote fixo (sem risco), stop e alvo
//     opcionais (arrastados depois no grafico do Apex).
//   - 2.08: linhas de ordem no grafico do Apex (estilo TV): mover SL/TP,
//     fechar posicao, mover e cancelar pendente, sempre por ticket e so
//     para o ativo deste grafico.

const string APEX_DIR="ApexBridge";
const ulong APEX_STATE_MS=500;

bool apex_ready=false;
int apex_lock=INVALID_HANDLE;
string apex_tag="";
string apex_last_id="";
string apex_problem="";
ulong apex_state_tick=0;
void ApexTicketAction(string id,string action,string &keys[],string &values[]);

string ApexSafe(string text)
{
   string out="";
   for(int i=0;i<StringLen(text);i++)
   {
      ushort c=StringGetCharacter(text,i);
      bool ok=(c>=48 && c<=57) || (c>=65 && c<=90) || (c>=97 && c<=122) || c==46 || c==45 || c==95;
      out+=ok?ShortToString(c):"_";
   }
   return out;
}
string ApexClean(string text)
{
   StringReplace(text,"\r"," "); StringReplace(text,"\n"," ");
   return text;
}
string ApexFile(string kind,string ext=".txt") { return APEX_DIR+"\\"+kind+"_"+apex_tag+ext; }

bool ApexLoginListed()
{
   string list=InpApexAllowedLogins;
   StringReplace(list," ","");
   if(list=="") return false;
   string items[];
   int n=StringSplit(list,',',items);
   string login=(string)AccountInfoInteger(ACCOUNT_LOGIN);
   for(int i=0;i<n;i++) if(items[i]==login) return true;
   return false;
}
string ApexTradeModeText()
{
   ENUM_ACCOUNT_TRADE_MODE mode=(ENUM_ACCOUNT_TRADE_MODE)AccountInfoInteger(ACCOUNT_TRADE_MODE);
   if(mode==ACCOUNT_TRADE_MODE_DEMO) return "DEMO";
   if(mode==ACCOUNT_TRADE_MODE_CONTEST) return "CONTEST";
   if(mode==ACCOUNT_TRADE_MODE_REAL) return "REAL";
   return "UNKNOWN";
}
// Motivo para recusar comandos do Apex; vazio quando permitido.
string ApexGateReason()
{
   if(!InpApexBridge) return "Ponte Apex desligada (InpApexBridge=false).";
   if(apex_problem!="") return apex_problem;
   bool demo=(ApexTradeModeText()=="DEMO");
   if(InpApexDemoOnly && !demo && !ApexLoginListed())
      return "Conta "+ApexTradeModeText()+": Apex so executa em DEMO. Libere o login em InpApexAllowedLogins.";
   if(InpCopyRole==COPY_FOLLOWER) return "SEGUIDOR do copy: entradas pelo Apex bloqueadas.";
   return "";
}

bool ApexNum(string raw,double &out)
{
   StringTrimLeft(raw); StringTrimRight(raw); StringReplace(raw,",",".");
   int dots=0,digits=0;
   for(int i=0;i<StringLen(raw);i++)
   {
      ushort c=StringGetCharacter(raw,i);
      if(c==46) { dots++; if(dots>1) return false; }
      else if(c>=48 && c<=57) digits++;
      else return false;
   }
   if(digits==0) return false;
   out=StringToDouble(raw);
   return MathIsValidNumber(out) && out>=0;
}
bool ApexIdOK(string id)
{
   int n=StringLen(id);
   if(n<8 || n>40) return false;
   for(int i=0;i<n;i++)
   {
      ushort c=StringGetCharacter(id,i);
      if(!((c>=48 && c<=57) || (c>=65 && c<=90) || (c>=97 && c<=122) || c==45)) return false;
   }
   return true;
}
string ApexGet(string &keys[],string &values[],string key)
{
   for(int i=0;i<ArraySize(keys);i++) if(keys[i]==key) return values[i];
   return "";
}

bool ApexWrite(string kind,string &lines[])
{
   string temp=ApexFile(kind,".tmp");
   int h=FileOpen(temp,FILE_WRITE|FILE_TXT|FILE_ANSI|FILE_COMMON);
   if(h==INVALID_HANDLE) return false;
   bool ok=true;
   for(int i=0;i<ArraySize(lines);i++) ok=(FileWriteString(h,ApexClean(lines[i])+"\r\n")>0) && ok;
   FileFlush(h); FileClose(h);
   if(!ok) { FileDelete(temp,FILE_COMMON); return false; }
   bool moved=FileMove(temp,FILE_COMMON,ApexFile(kind),FILE_COMMON|FILE_REWRITE);
   if(!moved) { Sleep(20); moved=FileMove(temp,FILE_COMMON,ApexFile(kind),FILE_COMMON|FILE_REWRITE); }
   if(!moved) FileDelete(temp,FILE_COMMON);
   return moved;
}
void ApexAdd(string &lines[],string key,string value)
{
   int n=ArraySize(lines);
   ArrayResize(lines,n+1);
   lines[n]=key+"="+value;
}

bool ApexInit()
{
   apex_ready=false; apex_problem=""; apex_last_id=""; apex_state_tick=0;
   apex_tag=(string)AccountInfoInteger(ACCOUNT_LOGIN)+"_"+ApexSafe(_Symbol);
   if(!InpApexBridge) return true;
   if(InpApexMaxAgeSeconds<2 || InpApexMaxAgeSeconds>60)
   { Print("InpApexMaxAgeSeconds deve ficar entre 2 e 60."); return false; }
   if(MQLInfoInteger(MQL_TESTER)) { apex_problem="Ponte Apex indisponivel no testador."; return true; }
   FolderCreate(APEX_DIR,FILE_COMMON);
   // Sem FILE_SHARE_*: uma segunda instancia no mesmo ativo/conta nao consegue abrir.
   apex_lock=FileOpen(ApexFile("lock",".lck"),FILE_READ|FILE_WRITE|FILE_BIN|FILE_COMMON);
   if(apex_lock==INVALID_HANDLE)
   {
      apex_problem="Outra BoletaRisco ja atende o Apex neste ativo/conta.";
      Print("BoletaRisco Apex: ",apex_problem);
      return true;
   }
   // Pedido antigo (de antes de anexar a EA) nunca e executado.
   FileDelete(ApexFile("cmd"),FILE_COMMON);
   FileDelete(ApexFile("work"),FILE_COMMON);
   apex_ready=true;
   PrintFormat("BoletaRisco Apex: ponte ativa para %s (conta %s). %s",_Symbol,ApexTradeModeText(),
               ApexGateReason()==""?"Aceitando comandos.":ApexGateReason());
   return true;
}
void ApexDeinit()
{
   if(apex_lock!=INVALID_HANDLE)
   {
      FileDelete(ApexFile("state"),FILE_COMMON); // o Apex percebe na hora que a EA saiu
      FileClose(apex_lock); apex_lock=INVALID_HANDLE;
      FileDelete(ApexFile("lock",".lck"),FILE_COMMON);
   }
   apex_ready=false;
}

void ApexPublishState()
{
   string lines[];
   QuotePlan p; string why="";
   bool preview=PreviewPlan(p,why);
   string gate=ApexGateReason();
   string block=TradingBlockReason();
   double fld=0;
   int open_positions=0,open_orders=0;
   double floating=0;
   for(int i=0;i<PositionsTotal();i++)
      if(PositionGetTicket(i)>0 && SelectedPositionInScope())
      { open_positions++; floating+=PositionGetDouble(POSITION_PROFIT)+PositionGetDouble(POSITION_SWAP); }
   for(int i=0;i<OrdersTotal();i++) if(OrderGetTicket(i)>0 && SelectedOrderInScope()) open_orders++;
   ApexAdd(lines,"v","1");
   ApexAdd(lines,"updated",(string)(long)TimeGMT());
   ApexAdd(lines,"ea_version","2.15");
   ApexAdd(lines,"login",(string)AccountInfoInteger(ACCOUNT_LOGIN));
   ApexAdd(lines,"server",AccountInfoString(ACCOUNT_SERVER));
   ApexAdd(lines,"currency",AccountInfoString(ACCOUNT_CURRENCY));
   ApexAdd(lines,"trade_mode",ApexTradeModeText());
   ApexAdd(lines,"symbol",_Symbol);
   ApexAdd(lines,"digits",(string)_Digits);
   ApexAdd(lines,"bridge_enabled",InpApexBridge?"1":"0");
   ApexAdd(lines,"accepting",(gate=="" && apex_ready)?"1":"0");
   ApexAdd(lines,"gate_reason",gate);
   ApexAdd(lines,"block_reason",block);
   ApexAdd(lines,"copy_role",InpCopyRole==COPY_LEADER?"LEADER":(InpCopyRole==COPY_FOLLOWER?"FOLLOWER":"OFF"));
   ApexAdd(lines,"scope",InpScope==SCOPE_MAGIC?"MAGIC":(InpScope==SCOPE_SYMBOL?"SYMBOL":"ACCOUNT"));
   ApexAdd(lines,"risk_unit",risk_percent?"PCT":"USD");
   ApexAdd(lines,"field_risk",Number("risk",fld)?DoubleToString(fld,2):"");
   ApexAdd(lines,"field_target",Number("target",fld)?DoubleToString(fld,2):"");
   ApexAdd(lines,"field_stop",Number("stop",fld)?DoubleToString(fld,_Digits):"");
   ApexAdd(lines,"field_entry",Number("entry",fld)?DoubleToString(fld,_Digits):"");
   ApexAdd(lines,"preview_ok",preview?"1":"0");
   ApexAdd(lines,"preview_why",preview?"":why);
   ApexAdd(lines,"preview_volume",preview?DoubleToString(p.volume,8):"");
   ApexAdd(lines,"preview_loss",preview?DoubleToString(p.loss,2):"");
   ApexAdd(lines,"preview_reward",preview?DoubleToString(p.reward,2):"");
   ApexAdd(lines,"preview_tp",preview?DoubleToString(p.tp,_Digits):"");
   ApexAdd(lines,"preview_margin",preview?DoubleToString(p.margin,2):"");
   ApexAdd(lines,"daily_tracked",GlobalVariableCheck(DailyKey("day"))?"1":"0");
   ApexAdd(lines,"daily_locked",daily_locked?"1":"0");
   ApexAdd(lines,"daily_error",daily_error?"1":"0");
   ApexAdd(lines,"daily_result",DoubleToString(daily_result,2));
   ApexAdd(lines,"daily_profit_limit",DoubleToString(InpDailyProfitUSD,2));
   ApexAdd(lines,"daily_loss_limit",DoubleToString(InpDailyLossUSD,2));
   ApexAdd(lines,"daily_message",daily_message);
   ApexAdd(lines,"pause_minutes_left",PauseActive()?(string)PauseMinutesLeft():"0");
   ApexAdd(lines,"news_blocked",news_blocked?"1":"0");
   ApexAdd(lines,"close_window",CloseAllWindow()?"1":"0");
   ApexAdd(lines,"spread_points",(string)SymbolInfoInteger(_Symbol,SYMBOL_SPREAD));
   ApexAdd(lines,"max_spread_points",(string)InpMaxSpreadPoints);
   ApexAdd(lines,"partial_percent",DoubleToString(InpPartialClosePercent,0));
   ApexAdd(lines,"open_positions",(string)open_positions);
   ApexAdd(lines,"open_orders",(string)open_orders);
   ApexAdd(lines,"open_result",DoubleToString(floating,2));
   ApexAdd(lines,"balance",DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE),2));
   ApexAdd(lines,"equity",DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY),2));
   ApexAdd(lines,"last_status",apex_status);
   ApexAdd(lines,"last_status_error",apex_status_error?"1":"0");
   ApexWrite("state",lines);
}

void ApexAck(string id,bool ok,string message,string action)
{
   string lines[];
   ApexAdd(lines,"v","1");
   ApexAdd(lines,"id",id);
   ApexAdd(lines,"action",action);
   ApexAdd(lines,"ok",ok?"1":"0");
   ApexAdd(lines,"message",message);
   ApexAdd(lines,"ticket",(string)apex_ticket);
   ApexAdd(lines,"volume",apex_plan_valid?DoubleToString(apex_plan.volume,8):"");
   ApexAdd(lines,"entry",apex_plan_valid?DoubleToString(apex_plan.entry,_Digits):"");
   ApexAdd(lines,"sl",apex_plan_valid?DoubleToString(apex_plan.sl,_Digits):"");
   ApexAdd(lines,"tp",apex_plan_valid?DoubleToString(apex_plan.tp,_Digits):"");
   ApexAdd(lines,"loss",apex_plan_valid?DoubleToString(apex_plan.loss,2):"");
   ApexAdd(lines,"updated",(string)(long)TimeGMT());
   if(!ApexWrite("ack",lines)) PrintFormat("BoletaRisco Apex: falha ao gravar resposta do pedido %s.",id);
   PrintFormat("BoletaRisco Apex: pedido %s %s -> %s: %s",id,action,ok?"OK":"RECUSADO",message);
   JournalNote(ok?"APEX_OK":"APEX_RECUSADO",action+" "+id+": "+message,_Symbol);
}

// Copia os valores do Apex para os campos do painel, como se fossem digitados.
bool ApexApplyFields(string &keys[],string &values[],bool pending,string &why)
{
   double risk=0,target=0,stop=0,entry=0,lot=0;
   string unit=ApexGet(keys,values,"risk_unit");
   if(unit!="USD" && unit!="PCT") { why="Unidade de risco invalida."; return false; }
   string raw_lot=ApexGet(keys,values,"lot"), raw_stop=ApexGet(keys,values,"stop"), raw_target=ApexGet(keys,values,"target");
   if(raw_lot!="" && (!ApexNum(raw_lot,lot) || lot<=0)) { why="Lote invalido."; return false; }
   bool fixed=(lot>0);
   if(!fixed && (!ApexNum(ApexGet(keys,values,"risk"),risk) || risk<=0)) { why="Risco invalido."; return false; }
   if(raw_target!="" && (!ApexNum(raw_target,target) || target<=0)) { why="Alvo em USD invalido."; return false; }
   if(raw_stop!="" && (!ApexNum(raw_stop,stop) || stop<=0)) { why="Stop invalido."; return false; }
   if(!fixed && stop<=0) { why="Stop invalido."; return false; }
   string raw_entry=ApexGet(keys,values,"entry");
   if(raw_entry!="" && !ApexNum(raw_entry,entry)) { why="Entrada invalida."; return false; }
   if(pending && entry<=0) { why="Informe o preco da ordem pendente."; return false; }
   if(risk_percent!=(unit=="PCT"))
   {
      risk_percent=(unit=="PCT");
      StateSave("riskpct",risk_percent?1:0);
   }
   apex_fixed_lot=lot;
   apex_no_tp=(target<=0);
   if(!fixed) SetText("risk",DoubleToString(risk,2));
   SetText("target",target>0?DoubleToString(target,2):"");
   SetText("stop",stop>0?DoubleToString(TickRound(stop),_Digits):"");
   if(raw_entry!="") SetText("entry",DoubleToString(entry>0?TickRound(entry):0,_Digits));
   SyncStopLine();
   return true;
}

void ApexExecute(string &keys[],string &values[])
{
   string id=ApexGet(keys,values,"id");
   string action=ApexGet(keys,values,"action");
   apex_ticket=0; apex_plan_valid=false; apex_status=""; apex_status_error=false;
   string gate=ApexGateReason();
   if(gate!="") { ApexAck(id,false,gate,action); return; }
   if(action=="PREVIEW")
   {
      string why;
      bool ok=ApexApplyFields(keys,values,false,why);
      Refresh();
      ApexAck(id,ok,ok?"Campos atualizados no painel. Nenhuma ordem enviada.":why,action);
      return;
   }
   if(action=="ENTRY")
   {
      string kind=ApexGet(keys,values,"order_type");
      ENUM_ORDER_TYPE type=ORDER_TYPE_BUY;
      if(kind=="BUY") type=ORDER_TYPE_BUY;
      else if(kind=="SELL") type=ORDER_TYPE_SELL;
      else if(kind=="BUY_LIMIT") type=ORDER_TYPE_BUY_LIMIT;
      else if(kind=="SELL_LIMIT") type=ORDER_TYPE_SELL_LIMIT;
      else if(kind=="BUY_STOP") type=ORDER_TYPE_BUY_STOP;
      else if(kind=="SELL_STOP") type=ORDER_TYPE_SELL_STOP;
      else { ApexAck(id,false,"Tipo de ordem invalido.",action); return; }
      bool pending=(type!=ORDER_TYPE_BUY && type!=ORDER_TYPE_SELL);
      string why;
      if(!ApexApplyFields(keys,values,pending,why)) { ApexAck(id,false,why,action); return; }
      armed="";
      busy=true;
      SendEntry(type); // mesmas verificacoes do botao do painel
      busy=false;
      Refresh();
      bool ok=(apex_status!="" && !apex_status_error && apex_ticket>0);
      ApexAck(id,ok,apex_status!=""?apex_status:"Sem resposta da boleta.",action+" "+kind);
      return;
   }
   if(action=="CLOSE" || action=="CANCEL" || action=="BE" || action=="PARTIAL")
   {
      if(!TradingReady()) { ApexAck(id,false,apex_status,action); return; }
      armed="";
      busy=true;
      if(action=="CLOSE") ClosePositions();
      if(action=="CANCEL") CancelOrders();
      if(action=="BE") BreakEven();
      if(action=="PARTIAL") ClosePartial();
      busy=false;
      Refresh();
      ApexAck(id,!apex_status_error,apex_status,action);
      return;
   }
   if(action=="MODIFY_POSITION" || action=="CLOSE_POSITION" || action=="MODIFY_ORDER" || action=="CANCEL_ORDER")
   { ApexTicketAction(id,action,keys,values); return; }
   ApexAck(id,false,"Acao desconhecida.",action);
}

// Acoes por ticket vindas das linhas de ordem do grafico do Apex.
void ApexTicketAction(string id,string action,string &keys[],string &values[])
{
   double raw_ticket=0;
   if(!ApexNum(ApexGet(keys,values,"ticket"),raw_ticket) || raw_ticket<1) { ApexAck(id,false,"Ticket invalido.",action); return; }
   ulong ticket=(ulong)raw_ticket;
   if(!TradingReady()) { ApexAck(id,false,apex_status,action); return; }
   double sl=0,tp=0,price=0;
   bool has_sl=ApexGet(keys,values,"sl")!="", has_tp=ApexGet(keys,values,"tp")!="";
   if(has_sl && !ApexNum(ApexGet(keys,values,"sl"),sl)) { ApexAck(id,false,"Stop invalido.",action); return; }
   if(has_tp && !ApexNum(ApexGet(keys,values,"tp"),tp)) { ApexAck(id,false,"Alvo invalido.",action); return; }
   bool ok=false; string what="";
   busy=true;
   if(action=="MODIFY_POSITION" || action=="CLOSE_POSITION")
   {
      if(!PositionSelectByTicket(ticket) || PositionGetString(POSITION_SYMBOL)!=_Symbol)
      { busy=false; ApexAck(id,false,"Posicao nao encontrada neste ativo.",action); return; }
      if(action=="CLOSE_POSITION")
      {
         trade.SetTypeFillingBySymbol(_Symbol);
         ok=TradeResultOK(trade.PositionClose(ticket,InpDeviationPoints)); what="Posicao encerrada";
      }
      else
      {
         double new_sl=has_sl?(sl>0?TickRound(sl):0):PositionGetDouble(POSITION_SL);
         double new_tp=has_tp?(tp>0?TickRound(tp):0):PositionGetDouble(POSITION_TP);
         ok=TradeResultOK(trade.PositionModify(ticket,new_sl,new_tp)); what="Stop/alvo atualizados";
      }
   }
   else
   {
      if(!OrderSelect(ticket) || OrderGetString(ORDER_SYMBOL)!=_Symbol)
      { busy=false; ApexAck(id,false,"Ordem pendente nao encontrada neste ativo.",action); return; }
      if(action=="CANCEL_ORDER") { ok=TradeResultOK(trade.OrderDelete(ticket)); what="Ordem cancelada"; }
      else
      {
         string raw_price=ApexGet(keys,values,"price");
         if(raw_price!="" && (!ApexNum(raw_price,price) || price<=0)) { busy=false; ApexAck(id,false,"Preco invalido.",action); return; }
         double new_price=raw_price!=""?TickRound(price):OrderGetDouble(ORDER_PRICE_OPEN);
         double new_sl=has_sl?(sl>0?TickRound(sl):0):OrderGetDouble(ORDER_SL);
         double new_tp=has_tp?(tp>0?TickRound(tp):0):OrderGetDouble(ORDER_TP);
         ok=TradeResultOK(trade.OrderModify(ticket,new_price,new_sl,new_tp,(ENUM_ORDER_TYPE_TIME)OrderGetInteger(ORDER_TYPE_TIME),(datetime)OrderGetInteger(ORDER_TIME_EXPIRATION)));
         what="Ordem atualizada";
      }
   }
   busy=false;
   string message=ok?StringFormat("%s (ticket %I64u).",what,ticket):StringFormat("Recusado pela corretora: %u %s",trade.ResultRetcode(),trade.ResultRetcodeDescription());
   Status(message,!ok);
   Refresh();
   ApexAck(id,ok,message,action);
}

// ---- Calendario economico do MT5 para o Apex (2.10/2.11) ----
// 2.11: a lista completa (1 dia atras a 7 a frente) so e montada a cada 30 min, com os eventos e
// paises em cache (nada de repetir CalendarEventById); o "Atual" vem de um arquivo pequeno
// (janela de +-30 min) a cada 60 s, ou 10 s perto de noticia. Assim a EA nunca fica ocupada.
ulong apex_calendar_full_tick=0,apex_calendar_live_tick=0;
ulong apex_calendar_live_ms=60000;
const ulong APEX_CALENDAR_FULL_MS=1800000;
ulong apex_cal_ids[];
MqlCalendarEvent apex_cal_events[];
string apex_cal_ccy[],apex_cal_code[];

int ApexCalendarEvent(ulong id)
{
   int n=ArraySize(apex_cal_ids);
   for(int i=0;i<n;i++) if(apex_cal_ids[i]==id) return i;
   MqlCalendarEvent ev; MqlCalendarCountry country;
   if(!CalendarEventById(id,ev) || !CalendarCountryById(ev.country_id,country)) return -1;
   ArrayResize(apex_cal_ids,n+1); ArrayResize(apex_cal_events,n+1); ArrayResize(apex_cal_ccy,n+1); ArrayResize(apex_cal_code,n+1);
   apex_cal_ids[n]=id; apex_cal_events[n]=ev; apex_cal_ccy[n]=country.currency; apex_cal_code[n]=country.code;
   return n;
}

string ApexCalendarValue(MqlCalendarValue &v,MqlCalendarEvent &ev,int which)
{
   bool has=(which==0?v.HasActualValue():which==1?v.HasForecastValue():v.HasPreviousValue());
   if(!has) return "";
   double x=(which==0?v.GetActualValue():which==1?v.GetForecastValue():v.GetPreviousValue());
   string suffix="";
   if(ev.multiplier==CALENDAR_MULTIPLIER_THOUSANDS) suffix="K";
   else if(ev.multiplier==CALENDAR_MULTIPLIER_MILLIONS) suffix="M";
   else if(ev.multiplier==CALENDAR_MULTIPLIER_BILLIONS) suffix="B";
   else if(ev.multiplier==CALENDAR_MULTIPLIER_TRILLIONS) suffix="T";
   if(ev.unit==CALENDAR_UNIT_PERCENT) suffix=suffix+"%";
   return DoubleToString(x,(int)MathMin(4,MathMax(0,(long)ev.digits)))+suffix;
}

// kind="calendar" (lista completa) ou "calendar_live" (janela curta, so para o "Atual").
void ApexPublishCalendar(string kind,datetime from,datetime to)
{
   MqlCalendarValue values[];
   datetime now=TimeTradeServer();
   ResetLastError();
   if(!CalendarValueHistory(values,from,to)) return;
   string lines[];
   ApexAdd(lines,"v","1");
   ApexAdd(lines,"updated",(string)(long)TimeGMT());
   ApexAdd(lines,"server_time",(string)(long)now);
   int n=ArraySize(values),written=0;
   bool near=false;
   for(int i=0;i<n && written<1500;i++)
   {
      int k=ApexCalendarEvent(values[i].event_id);
      if(k<0) continue;
      if(apex_cal_events[k].type==CALENDAR_TYPE_HOLIDAY && apex_cal_events[k].importance==CALENDAR_IMPORTANCE_NONE) continue;
      if(apex_cal_events[k].importance>=CALENDAR_IMPORTANCE_MODERATE && MathAbs((long)values[i].time-(long)now)<=600) near=true;
      string name=apex_cal_events[k].name; StringReplace(name,"|","/");
      // ev=tempo|moeda|importancia(0-3)|evento|atual|projecao|anterior|pais|id
      ApexAdd(lines,"ev",(string)(long)values[i].time+"|"+apex_cal_ccy[k]+"|"+(string)(int)apex_cal_events[k].importance+"|"+name+"|"
              +ApexCalendarValue(values[i],apex_cal_events[k],0)+"|"+ApexCalendarValue(values[i],apex_cal_events[k],1)+"|"
              +ApexCalendarValue(values[i],apex_cal_events[k],2)+"|"+apex_cal_code[k]+"|"+(string)values[i].id);
      written++;
   }
   if(kind=="calendar_live") apex_calendar_live_ms=near?10000:60000;
   string temp=APEX_DIR+"\\"+kind+"_"+(string)AccountInfoInteger(ACCOUNT_LOGIN)+".tmp";
   string path=APEX_DIR+"\\"+kind+"_"+(string)AccountInfoInteger(ACCOUNT_LOGIN)+".txt";
   int h=FileOpen(temp,FILE_WRITE|FILE_TXT|FILE_ANSI|FILE_COMMON);
   if(h==INVALID_HANDLE) return;
   for(int i=0;i<ArraySize(lines);i++) FileWriteString(h,ApexClean(lines[i])+"\r\n");
   FileFlush(h); FileClose(h);
   if(!FileMove(temp,FILE_COMMON,path,FILE_COMMON|FILE_REWRITE)) FileDelete(temp,FILE_COMMON);
}

void ApexCalendarTick()
{
   datetime now=TimeTradeServer();
   if(apex_calendar_full_tick==0 || GetTickCount64()-apex_calendar_full_tick>=APEX_CALENDAR_FULL_MS)
   {
      apex_calendar_full_tick=GetTickCount64(); apex_calendar_live_tick=GetTickCount64();
      ApexPublishCalendar("calendar",now-86400,now+7*86400);
      ApexPublishCalendar("calendar_live",now-1800,now+1800);
      ApexPublishState(); // estado sempre fresco, mesmo depois da lista grande
      apex_state_tick=GetTickCount64();
      return;
   }
   if(GetTickCount64()-apex_calendar_live_tick>=apex_calendar_live_ms)
   { apex_calendar_live_tick=GetTickCount64(); ApexPublishCalendar("calendar_live",now-1800,now+1800); }
}

void ApexPoll()
{
   if(!apex_ready) return;
   ApexCalendarTick();
   if(GetTickCount64()-apex_state_tick>=APEX_STATE_MS)
   { apex_state_tick=GetTickCount64(); ApexPublishState(); }
   if(busy || !FileIsExist(ApexFile("cmd"),FILE_COMMON)) return;
   // Reserva o pedido antes de ler: se algo falhar daqui em diante, ele nao e executado de novo.
   if(!FileMove(ApexFile("cmd"),FILE_COMMON,ApexFile("work"),FILE_COMMON|FILE_REWRITE)) return;
   string keys[],values[];
   int h=FileOpen(ApexFile("work"),FILE_READ|FILE_TXT|FILE_ANSI|FILE_COMMON);
   if(h==INVALID_HANDLE) { FileDelete(ApexFile("work"),FILE_COMMON); return; }
   int count=0;
   while(!FileIsEnding(h) && count<40)
   {
      string line=FileReadString(h);
      int eq=StringFind(line,"=");
      if(eq<=0) continue;
      ArrayResize(keys,count+1); ArrayResize(values,count+1);
      keys[count]=StringSubstr(line,0,eq);
      values[count]=StringSubstr(line,eq+1);
      StringTrimRight(values[count]);
      count++;
   }
   FileClose(h);
   FileDelete(ApexFile("work"),FILE_COMMON);
   string id=ApexGet(keys,values,"id");
   if(!ApexIdOK(id)) { Print("BoletaRisco Apex: pedido sem id valido descartado."); return; }
   if(id==apex_last_id) { Print("BoletaRisco Apex: pedido repetido ignorado: ",id); return; }
   apex_last_id=id;
   string action=ApexGet(keys,values,"action");
   if(ApexGet(keys,values,"v")!="1") { ApexAck(id,false,"Versao do pedido incompativel. Atualize o Apex ou a EA.",action); return; }
   if(ApexGet(keys,values,"login")!=(string)AccountInfoInteger(ACCOUNT_LOGIN))
   { ApexAck(id,false,"Pedido para outra conta. Nada executado.",action); return; }
   if(ApexGet(keys,values,"symbol")!=_Symbol)
   { ApexAck(id,false,"Pedido para outro ativo. Nada executado.",action); return; }
   double created=0;
   if(!ApexNum(ApexGet(keys,values,"created"),created))
   { ApexAck(id,false,"Pedido sem horario. Nada executado.",action); return; }
   double age=(double)(long)TimeGMT()-created;
   if(age>InpApexMaxAgeSeconds || age<-5)
   { ApexAck(id,false,StringFormat("Pedido expirado (%.0f s). Nada executado.",age),action); return; }
   ApexExecute(keys,values);
   apex_state_tick=0; // publica o estado novo no proximo ciclo
}

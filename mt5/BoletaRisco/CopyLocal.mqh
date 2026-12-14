// Boleta Copy 2.06 — shared-folder transport, not a remote account API.
// This module is included by the SAME EA in leader and follower terminals.
struct CopyRow
{
   ulong id;
   string symbol;
   ENUM_ORDER_TYPE type;
   double volume,entry,sl,tp;
   ENUM_ORDER_TYPE_TIME time_type;
   datetime expiration;
};
CTrade copy_trade;
bool CopyResultOK(bool called)
{
   uint code=copy_trade.ResultRetcode();
   return called && (code==TRADE_RETCODE_DONE || code==TRADE_RETCODE_DONE_PARTIAL || code==TRADE_RETCODE_NO_CHANGES);
}
string copy_message="Copy desligado",copy_file="",copy_namespace="",copy_tag="";
bool copy_init_failed=false; // 2.13: copy recusado nesta conta, boleta segue sem ele
bool copy_paused=true,copy_storage_failed=false;
int copy_lock=INVALID_HANDLE;
long copy_bound_login=0;
string copy_bound_server="";
ulong copy_last_poll=0;
// Backoff em memoria: ajuste/saida rejeitado nao e repetido a cada 500 ms (evita metralhar o servidor da corretora).
ulong copy_retry_id[];
ulong copy_retry_at[];
bool CopyRetryReady(ulong id)
{
   for(int i=0;i<ArraySize(copy_retry_id);i++)
      if(copy_retry_id[i]==id) return GetTickCount64()-copy_retry_at[i]>=2000;
   return true;
}
void CopyRetryClear(ulong id)
{
   for(int i=0;i<ArraySize(copy_retry_id);i++)
      if(copy_retry_id[i]==id)
      {
         int last=ArraySize(copy_retry_id)-1;
         copy_retry_id[i]=copy_retry_id[last]; copy_retry_at[i]=copy_retry_at[last];
         ArrayResize(copy_retry_id,last); ArrayResize(copy_retry_at,last);
         return;
      }
}
void CopyRetryFail(ulong id)
{
   for(int i=0;i<ArraySize(copy_retry_id);i++)
      if(copy_retry_id[i]==id) { copy_retry_at[i]=GetTickCount64(); return; }
   int n=ArraySize(copy_retry_id);
   ArrayResize(copy_retry_id,n+1); ArrayResize(copy_retry_at,n+1);
   copy_retry_id[n]=id; copy_retry_at[n]=GetTickCount64();
}
void CopyPrepareFilling(string symbol)
{
   if(!copy_trade.SetTypeFillingBySymbol(symbol))
      PrintFormat("Copy: tipo de preenchimento indisponivel para %s; tentando fechar mesmo assim.",symbol);
}

string CopyKey(ulong id,string field) { return copy_namespace+(string)id+field; }
bool CopyPut(ulong id,string field,double value)
{
   if(GlobalVariableSet(CopyKey(id,field),value)==0)
   { copy_storage_failed=true; copy_message="Copy: falha ao salvar estado; entradas bloqueadas"; return false; }
   GlobalVariablesFlush(); return true;
}
double CopyGet(ulong id,string field) { return GlobalVariableGet(CopyKey(id,field)); }
string CopyComment(ulong id) { return copy_tag+(string)id; }
bool CopyOwned(string symbol,ulong magic,string comment)
{
   return magic==InpCopyMagic && StringFind(comment,copy_tag)==0;
}
string CopySymbol(string source)
{
   string pairs[]; int n=StringSplit(InpCopySymbolMap,';',pairs);
   for(int i=0;i<n;i++)
   {
      string item[];
      if(StringSplit(pairs[i],'=',item)!=2) continue;
      StringTrimLeft(item[0]); StringTrimRight(item[0]); StringTrimLeft(item[1]); StringTrimRight(item[1]);
      if(item[0]==source) return item[1];
   }
   return source; // Exact symbol only. Never guess suffixes or similar contracts.
}
bool CopyInit()
{
   if(InpCopyRole==COPY_OFF) return true;
   if(MQLInfoInteger(MQL_TESTER))
   { Print("Copy local: use graficos do terminal. O testador nao simula varios terminais."); return false; }
   if(AccountInfoString(ACCOUNT_CURRENCY)!="USD")
   { Print("Copy 2.05: lider e seguidoras precisam ser contas em USD."); return false; }
   if(StringLen(InpCopyGroup)<1 || StringLen(InpCopyGroup)>24 || InpCopyMagic==0 || InpCopyMagic==InpMagic ||
      InpCopyRiskUSD<=0 || InpCopyMaxAgeSeconds<2 || InpCopyMaxEntryDeviationPoints<1 || InpCopyMaxEntryDeviationStopPct<0 || InpCopyMaxEntryDeviationStopPct>100)
      return false;
   for(int i=0;i<StringLen(InpCopyGroup);i++)
   {
      ushort c=StringGetCharacter(InpCopyGroup,i);
      if(!((c>=48 && c<=57)||(c>=65 && c<=90)||(c>=97 && c<=122)||c==95||c==45)) return false;
   }
   long leader=InpCopyRole==COPY_LEADER?AccountInfoInteger(ACCOUNT_LOGIN):InpCopyLeaderLogin;
   string server=InpCopyRole==COPY_LEADER?AccountInfoString(ACCOUNT_SERVER):InpCopyLeaderServer;
   if(leader<=0 || server=="" || (InpCopyRole==COPY_FOLLOWER && leader==AccountInfoInteger(ACCOUNT_LOGIN) && server==AccountInfoString(ACCOUNT_SERVER)))
   { Print("Copy: informe login e servidor exatos da lider; origem e destino devem ser diferentes."); return false; }
   // Individual copied positions must not merge with unrelated/manual exposure.
   if(InpCopyRole==COPY_FOLLOWER && AccountInfoInteger(ACCOUNT_MARGIN_MODE)!=ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
   { Print("Copy 2.05: seguidora precisa ser conta HEDGING."); return false; }
   string identity=InpCopyGroup+"|"+(string)leader+"|"+server;
   copy_file="BRC2_"+(string)StableHash(identity)+".csv";
   copy_namespace="BC2_"+(string)StableHash(identity+"|"+(string)AccountInfoInteger(ACCOUNT_LOGIN)+"|"+AccountInfoString(ACCOUNT_SERVER))+"_";
   copy_tag=StringFormat("BC%08X_",StableHash(identity));
   string lockfile=copy_file+(InpCopyRole==COPY_LEADER?".writer":("."+(string)StableHash(copy_namespace)+".reader"))+".lock";
   // Exclusive handle across terminals; release on deinit/crash. One instance per role/account.
   copy_lock=FileOpen(lockfile,FILE_READ|FILE_WRITE|FILE_BIN|FILE_COMMON);
   if(copy_lock==INVALID_HANDLE) { Print("Copy: outra instancia ja usa este papel/conta/grupo, ou pasta indisponivel."); return false; }
   copy_trade.SetExpertMagicNumber(InpCopyMagic);
   copy_trade.SetDeviationInPoints(InpDeviationPoints);
   copy_trade.SetAsyncMode(false);
   copy_bound_login=AccountInfoInteger(ACCOUNT_LOGIN); copy_bound_server=AccountInfoString(ACCOUNT_SERVER);
   copy_message="Copy pausado. Abra a aba COPIADOR.";
   return true;
}
void CopyDeinit()
{
   if(copy_lock!=INVALID_HANDLE) FileClose(copy_lock);
   copy_lock=INVALID_HANDLE;
}
bool CopyCollect(CopyRow &rows[])
{
   ArrayResize(rows,0);
   int pcount=PositionsTotal(),ocount=OrdersTotal();
   for(int i=0;i<pcount;i++)
   {
      if(PositionGetTicket(i)==0) return false;
      if((ulong)PositionGetInteger(POSITION_MAGIC)!=InpMagic) continue;
      int n=ArraySize(rows); ArrayResize(rows,n+1);
      rows[n].id=(ulong)PositionGetInteger(POSITION_IDENTIFIER);
      rows[n].symbol=PositionGetString(POSITION_SYMBOL);
      rows[n].type=PositionGetInteger(POSITION_TYPE)==POSITION_TYPE_BUY?ORDER_TYPE_BUY:ORDER_TYPE_SELL;
      rows[n].volume=PositionGetDouble(POSITION_VOLUME); rows[n].entry=PositionGetDouble(POSITION_PRICE_OPEN);
      rows[n].sl=PositionGetDouble(POSITION_SL); rows[n].tp=PositionGetDouble(POSITION_TP);
      rows[n].time_type=ORDER_TIME_GTC; rows[n].expiration=0;
   }
   for(int i=0;i<ocount;i++)
   {
      ulong ticket=OrderGetTicket(i);
      if(ticket==0) return false;
      if((ulong)OrderGetInteger(ORDER_MAGIC)!=InpMagic) continue;
      ENUM_ORDER_TYPE kind=(ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE);
      if(kind<ORDER_TYPE_BUY_LIMIT || kind>ORDER_TYPE_SELL_STOP) return false;
      int n=ArraySize(rows); ArrayResize(rows,n+1);
      rows[n].id=ticket; rows[n].symbol=OrderGetString(ORDER_SYMBOL); rows[n].type=kind;
      rows[n].volume=OrderGetDouble(ORDER_VOLUME_CURRENT); rows[n].entry=OrderGetDouble(ORDER_PRICE_OPEN);
      rows[n].sl=OrderGetDouble(ORDER_SL); rows[n].tp=OrderGetDouble(ORDER_TP);
      rows[n].time_type=(ENUM_ORDER_TYPE_TIME)OrderGetInteger(ORDER_TYPE_TIME);
      rows[n].expiration=(datetime)OrderGetInteger(ORDER_TIME_EXPIRATION);
   }
   if(pcount!=PositionsTotal() || ocount!=OrdersTotal()) return false;
   for(int i=0;i<ArraySize(rows);i++)
      for(int j=0;j<i;j++) if(rows[i].id==rows[j].id) return false;
   return ArraySize(rows)<=200;
}
void CopyPublish()
{
   if(!TerminalInfoInteger(TERMINAL_CONNECTED)) { copy_message="Copy: lider desconectada; publicacao suspensa"; return; }
   CopyRow rows[];
   if(!CopyCollect(rows)) { copy_message="Copy: fonte mudou ou contem itens nao suportados"; return; }
   string temp=copy_file+".tmp";
   int h=FileOpen(temp,FILE_WRITE|FILE_CSV|FILE_ANSI|FILE_COMMON,';',CP_UTF8);
   if(h==INVALID_HANDLE) { copy_message="Copy: nao foi possivel gravar snapshot"; return; }
   bool ready=!copy_paused && !daily_locked && !daily_error && TerminalInfoInteger(TERMINAL_CONNECTED);
   bool ok=FileWrite(h,"BRC2",InpCopyGroup,AccountInfoString(ACCOUNT_SERVER),(string)AccountInfoInteger(ACCOUNT_LOGIN),
                    (long)TimeGMT(),ready?1:0,ArraySize(rows))>0;
   for(int i=0;i<ArraySize(rows);i++)
   {
      CopyRow r=rows[i];
      ok=(FileWrite(h,(string)r.id,r.symbol,(int)r.type,DoubleToString(r.volume,8),DoubleToString(r.entry,10),
                    DoubleToString(r.sl,10),DoubleToString(r.tp,10),(int)r.time_type,(long)r.expiration)>0) && ok;
   }
   ok=(FileWrite(h,"END",ArraySize(rows))>0) && ok;
   FileFlush(h); FileClose(h);
   bool moved=ok && FileMove(temp,FILE_COMMON,copy_file,FILE_COMMON|FILE_REWRITE);
   if(ok && !moved) { Sleep(25); moved=FileMove(temp,FILE_COMMON,copy_file,FILE_COMMON|FILE_REWRITE); } // leitor pode estar com o arquivo aberto
   if(!moved)
   { copy_message="Copy: publicacao falhou; snapshot anterior mantido"; return; }
   copy_message=StringFormat("LIDER | %s | %d itens",ready?"publicando":"novas copias pausadas",ArraySize(rows));
}
long CopyReadInteger(int handle,bool &valid)
{
   string raw=FileReadString(handle);
   long value=StringToInteger(raw);
   if((string)value!=raw) valid=false;
   return value;
}
double CopyReadNumber(int handle,bool &valid)
{
   string raw=FileReadString(handle); int dots=0,digits=0;
   for(int i=0;i<StringLen(raw);i++)
   {
      ushort c=StringGetCharacter(raw,i);
      if(c==46) { dots++; if(dots>1) valid=false; }
      else if(c>=48 && c<=57) digits++;
      else valid=false;
   }
   double value=StringToDouble(raw);
   if(digits==0 || !MathIsValidNumber(value)) valid=false;
   return value;
}
bool CopyRead(CopyRow &rows[],bool &ready)
{
   ArrayResize(rows,0);
   int h=FileOpen(copy_file,FILE_READ|FILE_CSV|FILE_ANSI|FILE_COMMON|FILE_SHARE_READ,';',CP_UTF8);
   if(h==INVALID_HANDLE) { copy_message="Copy: aguardando arquivo da lider"; return false; }
   if(FileSize(h)>131072) { FileClose(h); copy_message="Copy: arquivo excede tamanho do protocolo"; return false; }
   bool valid=true;
   string version=FileReadString(h),group=FileReadString(h),server=FileReadString(h);
   long login=CopyReadInteger(h,valid);
   datetime stamp=(datetime)CopyReadInteger(h,valid);
   int can_enter=(int)CopyReadInteger(h,valid);
   int count=(int)CopyReadInteger(h,valid);
   if(!valid || version!="BRC2" || group!=InpCopyGroup || server!=InpCopyLeaderServer || login!=InpCopyLeaderLogin ||
      can_enter<0 || can_enter>1 || count<0 || count>200 || stamp>TimeGMT()+2 || TimeGMT()-stamp>InpCopyMaxAgeSeconds)
   { FileClose(h); copy_message="Copy: snapshot invalido, antigo ou de outra lider"; return false; }
   ArrayResize(rows,count);
   for(int i=0;i<count;i++)
   {
      string id=FileReadString(h);
      rows[i].id=(ulong)StringToInteger(id); rows[i].symbol=FileReadString(h);
      rows[i].type=(ENUM_ORDER_TYPE)CopyReadInteger(h,valid);
      rows[i].volume=CopyReadNumber(h,valid); rows[i].entry=CopyReadNumber(h,valid);
      rows[i].sl=CopyReadNumber(h,valid); rows[i].tp=CopyReadNumber(h,valid);
      rows[i].time_type=(ENUM_ORDER_TYPE_TIME)CopyReadInteger(h,valid);
      rows[i].expiration=(datetime)CopyReadInteger(h,valid);
      if(rows[i].id==0 || (string)rows[i].id!=id || rows[i].symbol=="" || rows[i].type<ORDER_TYPE_BUY || rows[i].type>ORDER_TYPE_SELL_STOP ||
         !MathIsValidNumber(rows[i].volume) || rows[i].volume<=0 || !MathIsValidNumber(rows[i].entry) || rows[i].entry<=0 ||
         !MathIsValidNumber(rows[i].sl) || rows[i].sl<0 || !MathIsValidNumber(rows[i].tp) || rows[i].tp<0 ||
         rows[i].time_type<ORDER_TIME_GTC || rows[i].time_type>ORDER_TIME_SPECIFIED_DAY) valid=false;
      for(int j=0;j<i;j++) if(rows[j].id==rows[i].id) valid=false;
   }
   string end=FileReadString(h); int endcount=(int)CopyReadInteger(h,valid);
   if(end!="END" || endcount!=count || !FileIsEnding(h)) valid=false;
   FileClose(h);
   if(!valid) { copy_message="Copy: snapshot incompleto; nenhuma acao"; return false; }
   ready=can_enter==1;
   return true;
}
int CopyFind(CopyRow &rows[],ulong id)
{
   for(int i=0;i<ArraySize(rows);i++) if(rows[i].id==id) return i;
   return -1;
}
ulong CopyPosition(ulong id)
{
   for(int i=0;i<PositionsTotal();i++)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket>0 && (ulong)PositionGetInteger(POSITION_MAGIC)==InpCopyMagic && PositionGetString(POSITION_COMMENT)==CopyComment(id)) return ticket;
   }
   return 0;
}
ulong CopyOrder(ulong id)
{
   for(int i=0;i<OrdersTotal();i++)
   {
      ulong ticket=OrderGetTicket(i);
      if(ticket>0 && (ulong)OrderGetInteger(ORDER_MAGIC)==InpCopyMagic && OrderGetString(ORDER_COMMENT)==CopyComment(id)) return ticket;
   }
   return 0;
}
bool CopyMissingFromSource(CopyRow &rows[])
{
   bool ok=true;
   // Only positions/orders owned by this group's copier. Never close unrelated exposure.
   for(int i=OrdersTotal()-1;i>=0;i--)
   {
      ulong ticket=OrderGetTicket(i); if(ticket==0) continue;
      string comment=OrderGetString(ORDER_COMMENT);
      if(!CopyOwned(OrderGetString(ORDER_SYMBOL),(ulong)OrderGetInteger(ORDER_MAGIC),comment)) continue;
      ulong id=(ulong)StringToInteger(StringSubstr(comment,StringLen(copy_tag)));
      if(CopyFind(rows,id)>=0) continue;
      if(CopyResultOK(copy_trade.OrderDelete(ticket))) CopyPut(id,"s",3); else ok=false;
   }
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i); if(ticket==0) continue;
      string comment=PositionGetString(POSITION_COMMENT);
      if(!CopyOwned(PositionGetString(POSITION_SYMBOL),(ulong)PositionGetInteger(POSITION_MAGIC),comment)) continue;
      ulong id=(ulong)StringToInteger(StringSubstr(comment,StringLen(copy_tag)));
      if(CopyFind(rows,id)>=0) continue;
      CopyPrepareFilling(PositionGetString(POSITION_SYMBOL));
      if(CopyResultOK(copy_trade.PositionClose(ticket,InpDeviationPoints)))
         CopyPut(id,"s",3);
      else ok=false;
   }
   return ok;
}
double CopyRoundVolume(string symbol,double volume)
{
   double step=SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP);
   if(step<=0) return 0;
   return NormalizeDouble(MathFloor(volume/step+0.000000001)*step,8);
}
// 2.15: motivo para NAO abrir a copia agora ("" = pode abrir). A tolerancia de preco e o maior entre
// os pontos fixos e uma fracao da distancia ate o stop: em indice (ex.: Nasdaq com 2 casas) 100 pontos
// sao so 1 ponto do indice, menor que o proprio spread, e a copia era sempre recusada.
string CopyEntryProblem(bool buy,bool market,double price,double entry,double sl,double point,double maxPoints,double stopPct)
{
   if(point<=0) return "especificacao do ativo indisponivel";
   if(sl<=0) return "operacao da lider sem stop (o lote da seguidora sai do risco ate o stop)";
   if(buy?sl>=price:sl<=price) return "stop da lider ja esta do outro lado do preco atual";
   if(!market) return "";
   double allowed=MathMax(maxPoints*point,MathAbs(entry-sl)*stopPct/100.0);
   double dev=MathAbs(price-entry);
   if(dev>allowed+point*0.5)
      return "preco andou "+DoubleToString(dev/point,0)+" pontos desde a entrada da lider (limite "+DoubleToString(allowed/point,0)+"); aguardando";
   return "";
}
bool CopyOpen(CopyRow &r)
{
   string symbol=CopySymbol(r.symbol);
   if(!SymbolSelect(symbol,true)) { copy_message="Copy: ativo nao encontrado: "+symbol; return false; }
   MqlTick tick;
   if(!SymbolInfoTick(symbol,tick) || tick.ask<=0 || tick.bid<=0 || TimeCurrent()-tick.time>InpCopyMaxAgeSeconds)
   { copy_message="Copy: cotacao indisponivel ou antiga: "+symbol; return false; }
   if(InpMaxSpreadPoints>0 && SymbolInfoInteger(symbol,SYMBOL_SPREAD)>InpMaxSpreadPoints)
   { copy_message="Copy: spread acima do limite em "+symbol; return false; }
   bool buy=r.type==ORDER_TYPE_BUY || r.type==ORDER_TYPE_BUY_LIMIT || r.type==ORDER_TYPE_BUY_STOP;
   bool market=r.type==ORDER_TYPE_BUY || r.type==ORDER_TYPE_SELL;
   double point=SymbolInfoDouble(symbol,SYMBOL_POINT),ticksize=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE);
   int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
   double price=market?(buy?tick.ask:tick.bid):r.entry;
   string problem=ticksize<=0?"especificacao do ativo indisponivel"
      :CopyEntryProblem(buy,market,price,r.entry,r.sl,point,InpCopyMaxEntryDeviationPoints,InpCopyMaxEntryDeviationStopPct);
   if(problem!="") { copy_message="Copy "+symbol+": "+problem; return false; }
   double sl=NormalizeDouble(MathRound(r.sl/ticksize)*ticksize,digits);
   double tp=NormalizeDouble(MathRound(r.tp/ticksize)*ticksize,digits);
   double minvol=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN),maxvol=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MAX);
   double loss=0;
   if(minvol<=0 || maxvol<minvol || !OrderCalcProfit(buy?ORDER_TYPE_BUY:ORDER_TYPE_SELL,symbol,minvol,price,sl,loss) || loss>=0)
   { copy_message="Copy: calculo de risco indisponivel"; return false; }
   double volume=CopyRoundVolume(symbol,MathMin(maxvol,InpCopyRiskUSD/((-loss/minvol)+InpCommissionPerLotUSD)));
   if(volume<minvol || !OrderCalcProfit(buy?ORDER_TYPE_BUY:ORDER_TYPE_SELL,symbol,volume,price,sl,loss) || -loss+InpCommissionPerLotUSD*volume>InpCopyRiskUSD+0.0000001)
   { copy_message="Copy: lote minimo excede risco"; return false; }
   double margin=0;
   if(!OrderCalcMargin(buy?ORDER_TYPE_BUY:ORDER_TYPE_SELL,symbol,volume,price,margin) || margin>AccountInfoDouble(ACCOUNT_MARGIN_FREE)*(1-InpFreeMarginReservePercent/100.0))
   { copy_message="Copy: margem insuficiente"; return false; }
   MqlTradeRequest req={}; MqlTradeCheckResult check={}; MqlTradeResult result={};
   req.action=market?TRADE_ACTION_DEAL:TRADE_ACTION_PENDING; req.magic=InpCopyMagic; req.symbol=symbol;
   req.volume=volume; req.type=r.type; req.price=price; req.sl=sl; req.tp=tp;
   req.deviation=InpDeviationPoints; req.comment=CopyComment(r.id); req.type_time=r.time_type; req.expiration=r.expiration;
   req.type_filling=ORDER_FILLING_RETURN;
   if(market)
   {
      long fill=SymbolInfoInteger(symbol,SYMBOL_FILLING_MODE);
      if((fill&SYMBOL_FILLING_FOK)!=0) req.type_filling=ORDER_FILLING_FOK;
      else if((fill&SYMBOL_FILLING_IOC)!=0) req.type_filling=ORDER_FILLING_IOC;
      else if(SymbolInfoInteger(symbol,SYMBOL_TRADE_EXEMODE)==SYMBOL_TRADE_EXECUTION_MARKET) return false;
   }
   if(!OrderCheck(req,check)) { copy_message="Copy: OrderCheck rejeitou "+check.comment; return false; }
   // Write-ahead receipt: uncertain sends are never automatically repeated.
   if(!CopyPut(r.id,"v",r.volume) || !CopyPut(r.id,"b",volume) || !CopyPut(r.id,"s",1)) return false;
   bool called=OrderSend(req,result);
   bool accepted=called && (result.retcode==TRADE_RETCODE_DONE || result.retcode==TRADE_RETCODE_PLACED || result.retcode==TRADE_RETCODE_DONE_PARTIAL);
   if(accepted) CopyPut(r.id,"s",2);
   copy_message=accepted?"Copy: ordem enviada; confira a conta":"Copy: envio incerto/rejeitado; SEM reenvio automatico";
   PrintFormat("Copy id=%I64u %s lote=%.8f retcode=%u %s",r.id,symbol,volume,result.retcode,result.comment);
   return accepted;
}
bool CopySync(CopyRow &r,ulong position,ulong order)
{
   if(!CopyRetryReady(r.id)) return true; // aguardando o intervalo apos uma rejeicao
   bool ok=true;
   if(position>0 && PositionSelectByTicket(position))
   {
      string symbol=PositionGetString(POSITION_SYMBOL);
      bool buy=PositionGetInteger(POSITION_TYPE)==POSITION_TYPE_BUY;
      if((buy && (r.type==ORDER_TYPE_SELL || r.type==ORDER_TYPE_SELL_LIMIT || r.type==ORDER_TYPE_SELL_STOP)) ||
         (!buy && (r.type==ORDER_TYPE_BUY || r.type==ORDER_TYPE_BUY_LIMIT || r.type==ORDER_TYPE_BUY_STOP)))
      { copy_message="Copy: inversao de direcao nao suportada"; return false; }
      double ticksize=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE);
      if(ticksize<=0 || r.sl<=0) return false; // never propagate removal of protection
      int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
      double sl=NormalizeDouble(MathRound(r.sl/ticksize)*ticksize,digits),tp=NormalizeDouble(MathRound(r.tp/ticksize)*ticksize,digits);
      if(MathAbs(PositionGetDouble(POSITION_SL)-sl)>ticksize/2 || MathAbs(PositionGetDouble(POSITION_TP)-tp)>ticksize/2)
         ok=CopyResultOK(copy_trade.PositionModify(position,sl,tp));
      double base=CopyGet(r.id,"v"),lots=CopyGet(r.id,"b");
      if(base<=0 || lots<=0) return false;
      if(r.volume>base+0.00000001) { copy_message="Copy: aumento de volume na lider nao replicado"; return false; }
      double current=PositionGetDouble(POSITION_VOLUME),desired=CopyRoundVolume(symbol,lots*r.volume/base);
      double minvol=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN),step=SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP);
      if(minvol<=0 || step<=0) return false;
      if(desired<minvol) desired=0;
      if(current-desired>=step-0.00000001)
      {
         CopyPrepareFilling(symbol);
         double closevol=CopyRoundVolume(symbol,current-desired);
         if(desired==0) ok=CopyResultOK(copy_trade.PositionClose(position,InpDeviationPoints)) && ok;
         else if(closevol>=minvol) ok=CopyResultOK(copy_trade.PositionClosePartial(position,closevol,InpDeviationPoints)) && ok;
      }
   }
   else if(order>0 && OrderSelect(order))
   {
      if(r.type==ORDER_TYPE_BUY || r.type==ORDER_TYPE_SELL)
      {
         // Do not chase a pending fill with a second market entry. Cancel unfilled local
         // pending, then wait for a human review. Already-filled local positions are synced above.
         ok=CopyResultOK(copy_trade.OrderDelete(order));
         if(ok) CopyPut(r.id,"s",3);
         copy_message="Copy: lider executou pendente antes da seguidora; sem perseguir entrada";
      }
      else
      {
         if((ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE)!=r.type || r.sl<=0) return false;
         string symbol=OrderGetString(ORDER_SYMBOL);
         double ticksize=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE);
         if(ticksize<=0) return false;
         int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
         double entry=NormalizeDouble(MathRound(r.entry/ticksize)*ticksize,digits);
         double sl=NormalizeDouble(MathRound(r.sl/ticksize)*ticksize,digits),tp=NormalizeDouble(MathRound(r.tp/ticksize)*ticksize,digits);
         if(MathAbs(OrderGetDouble(ORDER_PRICE_OPEN)-entry)>ticksize/2 || MathAbs(OrderGetDouble(ORDER_SL)-sl)>ticksize/2 ||
            MathAbs(OrderGetDouble(ORDER_TP)-tp)>ticksize/2 || OrderGetInteger(ORDER_TYPE_TIME)!=r.time_type || OrderGetInteger(ORDER_TIME_EXPIRATION)!=r.expiration)
            ok=CopyResultOK(copy_trade.OrderModify(order,entry,sl,tp,r.time_type,r.expiration,0));
      }
   }
   if(!ok) { CopyRetryFail(r.id); copy_message="Copy: ajuste/saida rejeitado; verifique Diario e Negociacao"; }
   else CopyRetryClear(r.id);
   return ok;
}
void CopyReceive()
{
   CopyRow rows[]; bool ready=false;
   if(!CopyRead(rows,ready))
   {
      if(copy_problem_since==0) copy_problem_since=GetTickCount64();
      copy_source_problem=(GetTickCount64()-copy_problem_since>=10000); // alerta so se persistir por 10 s
      return;
   }
   copy_problem_since=0; copy_source_problem=false;
   bool initialized=GlobalVariableCheck(CopyKey(0,"ready"));
   if(!initialized)
   {
      // First attach is a baseline only; never copy old positions implicitly.
      for(int i=0;i<ArraySize(rows);i++) if(!CopyPut(rows[i].id,"s",9)) return;
      if(!CopyPut(0,"ready",1)) return;
      copy_message="Copy: sincronizada; aguardando NOVAS operacoes"; return;
   }
   if(!TradingReady()) { copy_message=TradingBlockReason(); return; }
   bool clean=CopyMissingFromSource(rows);
   int tracked=0;
   for(int i=0;i<ArraySize(rows);i++)
   {
      ulong pos=CopyPosition(rows[i].id),ord=CopyOrder(rows[i].id);
      if(pos>0 || ord>0) { CopySync(rows[i],pos,ord); tracked++; continue; }
      int state=(int)CopyGet(rows[i].id,"s");
      if(state==1) { copy_message="Copy: envio sem confirmacao; revisao manual necessaria"; continue; }
      if(state==2) { CopyPut(rows[i].id,"s",3); continue; } // locally stopped/closed: never reopen
      if(state!=0) continue;
      if(copy_paused || !ready || daily_locked || daily_error || copy_storage_failed)
      { CopyPut(rows[i].id,"s",9); continue; } // skip, do not queue stale entries
      if(!CopyOpen(rows[i]))
      { if((int)CopyGet(rows[i].id,"s")==0) CopyPut(rows[i].id,"s",9); }
   }
   if(!clean) copy_message="Copy: falha ao encerrar/cancelar; nova tentativa no proximo ciclo";
   if(tracked==0 && copy_message=="") copy_message="Copy: aguardando operacoes";
}
void CopyCycle()
{
   if(InpCopyRole==COPY_OFF || copy_init_failed || copy_lock==INVALID_HANDLE || GetTickCount64()-copy_last_poll<500) return;
   copy_last_poll=GetTickCount64();
   if(AccountInfoInteger(ACCOUNT_LOGIN)!=copy_bound_login || AccountInfoString(ACCOUNT_SERVER)!=copy_bound_server ||
      AccountInfoString(ACCOUNT_CURRENCY)!="USD")
   { copy_message="Copy: conta alterada/incompativel; reinicie o EA"; return; }
   if(InpCopyRole==COPY_LEADER) CopyPublish();
   else CopyReceive();
}
void CopyToggle()
{
   if(InpCopyRole==COPY_OFF) { Status("Escolha LIDER ou SEGUIDOR nos parametros.",true); return; }
   if(copy_init_failed) { Status(copy_message,true); return; }
   copy_paused=!copy_paused;
   copy_message=copy_paused?"Copy pausado: continua gerenciando copias abertas":"Copy ativo: somente novas operacoes";
   Status(copy_message);
}

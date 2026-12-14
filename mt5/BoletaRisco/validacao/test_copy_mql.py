"""Controle de recebimento REAL extraido do MQL5 com APIs simuladas em C++.
Requer g++; nao e compilacao de EA nem teste contra MetaTrader/corretora.
"""
from pathlib import Path
import subprocess,tempfile
root=Path(__file__).resolve().parents[1]
s=(root/'CopyLocal.mqh').read_text()
def extract(name,returns):
 a=s.index(returns+' '+name+'(');b=s.index('{',a)+1;d=1
 while d:
  if s[b]=='{':d+=1
  elif s[b]=='}':d-=1
  b+=1
 return s[a:b]
shim=r'''
#include <string>
#include <vector>
#include <map>
#include <cassert>
#include <cmath>
#include <iostream>
using string=std::string;using ulong=unsigned long;
struct CopyRow{ulong id;};
std::vector<CopyRow> source;
std::map<string,double> data;std::map<ulong,bool> positions;
bool read_ok=true,ready=true,trade_ok=true,copy_paused=false,daily_locked=false,daily_error=false,copy_storage_failed=false;
int sends=0,syncs=0,missing=0;bool accept=true,uncertain=false;
string copy_message="";
bool copy_source_problem=false;unsigned long copy_problem_since=0,tick_recv=0;unsigned long GetTickCount64(){return tick_recv;}
string CopyKey(ulong id,string field){return std::to_string(id)+field;}
bool GlobalVariableCheck(string key){return data.count(key);}
bool CopyPut(ulong id,string field,double v){data[CopyKey(id,field)]=v;return true;}
double CopyGet(ulong id,string field){return data[CopyKey(id,field)];}
bool CopyRead(std::vector<CopyRow>& out,bool& can){out=source;can=ready;return read_ok;}
int ArraySize(std::vector<CopyRow>& a){return a.size();}
bool TradingReady(){return trade_ok;}
string TradingBlockReason(){return "permissao bloqueada";}
bool CopyMissingFromSource(std::vector<CopyRow>& rows){missing++;for(auto it=positions.begin();it!=positions.end();){bool found=false;for(auto r:rows)if(r.id==it->first)found=true;if(!found)it=positions.erase(it);else ++it;}return true;}
ulong CopyPosition(ulong id){return positions.count(id)?id:0;}
ulong CopyOrder(ulong){return 0;}
bool CopySync(CopyRow&,ulong,ulong){syncs++;return true;}
bool CopyOpen(CopyRow& row){sends++;CopyPut(row.id,"s",1);if(accept){positions[row.id]=true;if(!uncertain)CopyPut(row.id,"s",2);}return accept&&!uncertain;}
'''
fn=extract('CopyReceive','void').replace('CopyRow rows[];','std::vector<CopyRow> rows;')
tests=r'''
void reset(){source.clear();data.clear();positions.clear();read_ok=ready=trade_ok=accept=true;copy_paused=daily_locked=daily_error=copy_storage_failed=uncertain=false;sends=syncs=missing=0;}
int main(){
 reset();source={{1}};CopyReceive();CopyReceive();assert(sends==0&&CopyGet(1,"s")==9); // baseline
 source.push_back({2});CopyReceive();for(int i=0;i<100;i++)CopyReceive();assert(sends==1&&positions.count(2));
 positions.erase(2);CopyReceive();CopyReceive();assert(sends==1&&CopyGet(2,"s")==3); // local stop
 source={{3}};copy_paused=true;CopyReceive();copy_paused=false;CopyReceive();assert(sends==1); // skip paused
 source={{4}};daily_locked=true;CopyReceive();daily_locked=false;CopyReceive();assert(sends==1);
 source={{5}};daily_error=true;CopyReceive();daily_error=false;CopyReceive();assert(sends==1);
 source={{6}};copy_storage_failed=true;CopyReceive();copy_storage_failed=false;CopyReceive();assert(sends==1);
 source={{7}};accept=false;CopyReceive();accept=true;for(int i=0;i<10;i++)CopyReceive();assert(sends==2&&CopyGet(7,"s")==1);
 source={{8}};uncertain=true;CopyReceive();uncertain=false;CopyReceive();assert(sends==3&&positions.count(8));
 source.clear();read_ok=false;tick_recv=1000;CopyReceive();assert(positions.count(8)); // stale/malformed snapshot cannot close
 assert(!copy_source_problem&&copy_problem_since==1000); // ainda dentro dos 10 s: sem alerta
 tick_recv=9000;CopyReceive();assert(!copy_source_problem);
 tick_recv=11001;CopyReceive();assert(copy_source_problem); // persistiu por mais de 10 s
 read_ok=true;CopyReceive();assert(!copy_source_problem&&copy_problem_since==0); // voltou: limpa
 read_ok=true;copy_paused=true;CopyReceive();assert(positions.empty()); // exits while paused
 std::cout<<"CopyReceive extraido: baseline, duplicatas, pausa, trava, estado, resposta incerta e fonte invalida OK.\n";
}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'test.cpp').write_text(shim+fn+tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'test.cpp'),'-o',str(p/'test')],check=True)
 subprocess.run([str(p/'test')],check=True)
# Verify numeric volume rounding and result-code checks from the actual EA module.
shim2=r'''
#include <string>
#include <cmath>
#include <cassert>
#include <iostream>
using string=std::string;using uint=unsigned int;
const int SYMBOL_VOLUME_STEP=1,TRADE_RETCODE_DONE=10009,TRADE_RETCODE_DONE_PARTIAL=10010,TRADE_RETCODE_NO_CHANGES=10025;
struct Trade{uint code;uint ResultRetcode(){return code;}}copy_trade;
double step=.01;
double SymbolInfoDouble(string,int){return step;}
double MathFloor(double x){return std::floor(x);}
double NormalizeDouble(double x,int){return std::round(x*1e8)/1e8;}
'''
tests2=r'''
int main(){assert(std::abs(CopyRoundVolume("EURUSD",.099999999999999)-.1)<1e-8);assert(std::abs(CopyRoundVolume("EURUSD",.025)-.02)<1e-8);assert(CopyRoundVolume("EURUSD",.009)==0);step=0;assert(CopyRoundVolume("EURUSD",1)==0);
 copy_trade.code=10009;assert(CopyResultOK(true));assert(!CopyResultOK(false));copy_trade.code=10010;assert(CopyResultOK(true));copy_trade.code=10025;assert(CopyResultOK(true));copy_trade.code=10006;assert(!CopyResultOK(true));
 std::cout<<"Funcoes numericas/replies extraidas: passo de lote e retorno da instancia correta OK.\n";}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'test.cpp').write_text(shim2+extract('CopyRoundVolume','double')+extract('CopyResultOK','bool')+tests2)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'test.cpp'),'-o',str(p/'test')],check=True)
 subprocess.run([str(p/'test')],check=True)
# Source snapshot must never look empty just because enumeration failed mid-scan.
collect_shim=r'''
#include <string>
#include <vector>
#include <cassert>
#include <iostream>
using string=std::string;using ulong=unsigned long;using datetime=long;
using ENUM_ORDER_TYPE=int;using ENUM_ORDER_TYPE_TIME=int;
const int POSITION_MAGIC=1,POSITION_IDENTIFIER=2,POSITION_TYPE=3,POSITION_TYPE_BUY=0,POSITION_SYMBOL=4,POSITION_VOLUME=5,POSITION_PRICE_OPEN=6,POSITION_SL=7,POSITION_TP=8;
const int ORDER_MAGIC=1,ORDER_TYPE=2,ORDER_SYMBOL=3,ORDER_VOLUME_CURRENT=4,ORDER_PRICE_OPEN=5,ORDER_SL=6,ORDER_TP=7,ORDER_TYPE_TIME=8,ORDER_TIME_EXPIRATION=9;
const int ORDER_TYPE_BUY=0,ORDER_TYPE_SELL=1,ORDER_TYPE_BUY_LIMIT=2,ORDER_TYPE_SELL_STOP=5,ORDER_TIME_GTC=0;
struct CopyRow{ulong id;string symbol;int type;double volume,entry,sl,tp;int time_type;datetime expiration;};
int pcount=1,ocount=0,ptype=0,otype=2;bool failpos=false,failorder=false,mutate=false;ulong InpMagic=42,pmagic=42,omagic=42,pid=100,oid=200;
int PositionsTotal(){return pcount;}
int OrdersTotal(){return ocount;}
ulong PositionGetTicket(int){if(failpos)return 0;if(mutate)pcount=0;return 100;}
long PositionGetInteger(int k){if(k==POSITION_MAGIC)return pmagic;if(k==POSITION_IDENTIFIER)return pid;return ptype;}
string PositionGetString(int){return "EURUSD";}
double PositionGetDouble(int){return 1;}
ulong OrderGetTicket(int){return failorder?0:oid;}
long OrderGetInteger(int k){if(k==ORDER_MAGIC)return omagic;if(k==ORDER_TYPE)return otype;return 0;}
string OrderGetString(int){return "EURUSD";}
double OrderGetDouble(int){return 1;}
int ArraySize(std::vector<CopyRow>& v){return v.size();}
void ArrayResize(std::vector<CopyRow>& v,int n){v.resize(n);}
'''
collect=extract('CopyCollect','bool').replace('CopyRow &rows[]','std::vector<CopyRow> &rows')
collect_tests=r'''
int main(){std::vector<CopyRow> rows;assert(CopyCollect(rows)&&rows.size()==1&&rows[0].id==100);
 failpos=true;assert(!CopyCollect(rows));failpos=false;mutate=true;pcount=1;assert(!CopyCollect(rows));mutate=false;pcount=1;
 ocount=1;assert(CopyCollect(rows)&&rows.size()==2);otype=6;assert(!CopyCollect(rows));otype=2;
 failorder=true;assert(!CopyCollect(rows));failorder=false;oid=100;assert(!CopyCollect(rows));oid=200;
 pmagic=999;assert(CopyCollect(rows)&&rows.size()==1&&rows[0].id==200);
 std::cout<<"CopyCollect extraido: selecao falha, fonte mudou, duplicata, tipo nao suportado e magic isolado OK.\n";}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'test.cpp').write_text(collect_shim+collect+collect_tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'test.cpp'),'-o',str(p/'test')],check=True)
 subprocess.run([str(p/'test')],check=True)
# Compile the actual pending-order synchronization path with the official property name.
# The fixture deliberately defines ORDER_TYPE_TIME, never the invalid ORDER_TIME_TYPE.
sync_shim=r'''
#include <string>
#include <cmath>
#include <cassert>
#include <iostream>
using string=std::string;using ulong=unsigned long;using datetime=long;
const int ORDER_TYPE_BUY=0,ORDER_TYPE_SELL=1,ORDER_TYPE_BUY_LIMIT=2,ORDER_TYPE_SELL_LIMIT=3,ORDER_TYPE_BUY_STOP=4,ORDER_TYPE_SELL_STOP=5;
using ENUM_ORDER_TYPE=int;
const int POSITION_SYMBOL=1,POSITION_TYPE=2,POSITION_TYPE_BUY=0,POSITION_SL=3,POSITION_TP=4,POSITION_VOLUME=5;
const int SYMBOL_TRADE_TICK_SIZE=1,SYMBOL_DIGITS=2,SYMBOL_VOLUME_MIN=3,SYMBOL_VOLUME_STEP=4;
const int ORDER_TYPE=1,ORDER_SYMBOL=2,ORDER_PRICE_OPEN=3,ORDER_SL=4,ORDER_TP=5,ORDER_TYPE_TIME=6,ORDER_TIME_EXPIRATION=7;
struct CopyRow{ulong id=1;string symbol="EURUSD";int type=2;double volume=.1,entry=1.1,sl=1.09,tp=1.12;int time_type=2;datetime expiration=777;};
string copy_message="";bool modify_ok=true;int modifications=0,deletions=0,local_time=0;datetime local_expiration=0;
ulong InpDeviationPoints=10;double got_entry=0,got_sl=0,got_tp=0;int got_time=0;datetime got_expiration=0;
struct Trade{
 bool PositionModify(ulong,double,double){return true;}bool SetTypeFillingBySymbol(string){return true;}
 bool PositionClose(ulong,ulong){return true;}bool PositionClosePartial(ulong,double,ulong){return true;}
 bool OrderDelete(ulong){deletions++;return true;}
 bool OrderModify(ulong,double entry,double sl,double tp,int time,datetime expiration,double){modifications++;got_entry=entry;got_sl=sl;got_tp=tp;got_time=time;got_expiration=expiration;return modify_ok;}
}copy_trade;
bool PositionSelectByTicket(ulong){return false;}
string PositionGetString(int){return "EURUSD";}
long PositionGetInteger(int){return 0;}
double PositionGetDouble(int){return .1;}
bool OrderSelect(ulong){return true;}
long OrderGetInteger(int k){if(k==ORDER_TYPE)return 2;if(k==ORDER_TYPE_TIME)return local_time;if(k==ORDER_TIME_EXPIRATION)return local_expiration;return 0;}
string OrderGetString(int){return "EURUSD";}
double OrderGetDouble(int k){if(k==ORDER_PRICE_OPEN)return 1.1;if(k==ORDER_SL)return 1.09;return 1.12;}
double SymbolInfoDouble(string,int k){return k==SYMBOL_TRADE_TICK_SIZE?.00001:.01;}
long SymbolInfoInteger(string,int){return 5;}
double MathRound(double v){return std::round(v);}double MathAbs(double v){return std::abs(v);}
double NormalizeDouble(double v,int){return std::round(v*1e5)/1e5;}
bool CopyResultOK(bool called){return called;}
bool CopyPut(ulong,string,double){return true;}
double CopyGet(ulong,string){return .1;}
double CopyRoundVolume(string,double v){return std::floor(v/.01+1e-9)*.01;}
#include <vector>
template<class T> int ArraySize(std::vector<T>&v){return (int)v.size();}
template<class T> void ArrayResize(std::vector<T>&v,int n){v.resize(n);}
std::vector<ulong> copy_retry_id,copy_retry_at;ulong tick_now=0;ulong GetTickCount64(){return tick_now;}
template<class... A> void PrintFormat(A...){}
'''
sync_tests=r'''
int main(){CopyRow r;assert(CopySync(r,0,123));assert(modifications==1);assert(got_time==2&&got_expiration==777);assert(got_entry==1.1&&got_sl==1.09&&got_tp==1.12);
 local_time=2;local_expiration=777;assert(CopySync(r,0,123));assert(modifications==1); // no repeated modification
 local_time=0;modify_ok=false;assert(!CopySync(r,0,123));assert(copy_message.find("rejeitado")!=string::npos);
 int before=modifications;assert(CopySync(r,0,123));assert(modifications==before); // backoff: sem nova tentativa imediata
 tick_now+=2500;assert(!CopySync(r,0,123));assert(modifications==before+1); // apos o intervalo, tenta de novo
 modify_ok=true;tick_now+=2500;assert(CopySync(r,0,123));assert(copy_retry_id.empty()); // sucesso limpa o backoff
 r.type=0;assert(CopySync(r,0,123));assert(deletions==1); // no late market entry
 std::cout<<"CopySync extraido: validade/expiracao corretas, ajuste idempotente, rejeicao, backoff de reenvio e pendente atrasada OK.\n";}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'test.cpp').write_text(sync_shim+extract('CopyRetryReady','bool')+extract('CopyRetryClear','void')+extract('CopyRetryFail','void')+extract('CopyPrepareFilling','void')+extract('CopySync','bool')+sync_tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'test.cpp'),'-o',str(p/'test')],check=True)
 subprocess.run([str(p/'test')],check=True)

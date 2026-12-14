"""Testa o corpo real de DailyGuard em C++ com APIs de terminal simuladas.
Nao compila o EA em MQL5 e nao simula execucao em servidor/corretora.
"""
from pathlib import Path
import subprocess, tempfile
root=Path(__file__).resolve().parents[1]
s=(root/'BoletaRisco.mq5').read_text()
def body(name):
 start=s.index('bool '+name+'(')
 opening=s.index('{',start); level=1; end=opening+1
 while level:
  if s[end]=='{': level+=1
  elif s[end]=='}': level-=1
  end+=1
 return s[start:end]
shim=r'''
#include <string>
#include <map>
#include <cassert>
#include <iostream>
#include <cstdint>
#include <cmath>
bool MathIsValidNumber(double v){return std::isfinite(v);}
using string=std::string;
using datetime=long long;
using ulong=unsigned long;
const int TERMINAL_CONNECTED=1,TIME_DATE=1,TIME_MINUTES=2,ACCOUNT_CURRENCY=1,MQL_TESTER=1;
bool MQLInfoInteger(int){return false;}
struct MqlTick {datetime time=0;};
std::map<string,double> data;
string account="A", daily_prefix="",daily_session_symbol="EURUSD",daily_message="",daily_clock_hint="",_Symbol="EURUSD";
bool create_race=false;
bool connected=true,history_ok=true,storage_ok=true,clock_ok=true,close_ok=true;
bool daily_locked=false,daily_error=false,InpDailyWeekdaysOnly=false,InpDailyAutoSession=true,InpDailyFlattenAccount=true;
double InpDailyProfitUSD=100,InpDailyLossUSD=50,daily_result=0,pnl=0;
int InpDailyResetHour=0,InpDailyResetMinute=0,positions=0,orders=0,flushes=0,closes=0;
datetime now=100000,period=86400,next=172800,reference_time=100000;
string DailyKey(string item){return account+"_"+item;}
void DailyAccountKey(){}
bool GlobalVariableCheck(string key){return data.count(key);}
double GlobalVariableGet(string key){return data[key];}
bool GlobalVariableTemp(string key){if(create_race){data[key]=0;create_race=false;return false;}if(!storage_ok||data.count(key))return false;data[key]=0;return true;}
bool GlobalVariableSetOnCondition(string key,double value,double old){if(!storage_ok||!data.count(key)||data[key]!=old)return false; data[key]=value;return true;}
double DailyGet(string item){return data[DailyKey(item)];}
bool DailyPut(string item,double v){if(!storage_ok)return false;data[DailyKey(item)]=v;return true;}
void GlobalVariablesFlush(){++flushes;}
bool TerminalInfoInteger(int){return connected;}
string AccountInfoString(int){return "USD";}
datetime TimeLocal(){return now;}
datetime TimeCurrent(){return now;}
bool DailyClock(bool,datetime,datetime& p,datetime& n){p=period;n=next;return clock_ok;}
bool DailyHistory(datetime,datetime,double& result){result=pnl;return history_ok;}
void DailyFlatten(){++closes;if(close_ok){positions=0;orders=0;}}
int PositionsTotal(){return positions;}
int OrdersTotal(){return orders;}
unsigned StableHash(string){return 123;}
bool SymbolInfoTick(string,MqlTick& tick){tick.time=reference_time;return true;}
template<class... T> string StringFormat(const char*,T...){return "resultado";}
template<class... T> void PrintFormat(const char*,T...){}
int GetLastError(){return 4500;}
string TimeToString(datetime,int){return "proxima abertura";}
template<class T,unsigned long N> int ArraySize(T (&)[N]){return N;}
'''
tests=r'''
void fresh(){create_race=false;data.clear();account="A";now=100000;period=86400;next=172800;reference_time=100000;
 connected=history_ok=storage_ok=clock_ok=close_ok=true;daily_locked=daily_error=false;
 InpDailyProfitUSD=100;InpDailyLossUSD=50;pnl=0;positions=orders=closes=0;}
int main(){
 fresh();create_race=true;assert(DailyGuard());assert(DailyGuard()); // another chart creates it between check and create
 fresh();data[DailyKey("mutex")]=0;assert(DailyGuard());assert(DailyGuard()); // existing mutex / repeated timer
 fresh();data[DailyKey("mutex")]=now+20;assert(!DailyGuard());assert(data[DailyKey("mutex")]==now+20); // never overwrite lease
 fresh();assert(DailyGuard());pnl=99.99;assert(DailyGuard());pnl=100;assert(!DailyGuard());assert(DailyGet("lock")==1);
 pnl=0;assert(!DailyGuard()); // latch survives reversal
 daily_locked=false;assert(!DailyGuard()); // persisted state survives local restart
 account="B";assert(DailyGuard());account="A";assert(!DailyGuard()); // account isolation
 now=180000;period=172800;next=259200;reference_time=180000;assert(DailyGuard()); // next session unlock
 fresh();assert(DailyGuard());pnl=-50;assert(!DailyGuard());assert(DailyGet("lock")==2);
 InpDailyLossUSD=500;pnl=0;assert(!DailyGuard());assert(DailyGet("loss")==50); // raising cannot bypass
 fresh();assert(DailyGuard());InpDailyLossUSD=25;assert(DailyGuard());assert(DailyGet("loss")==25);
 pnl=-25;assert(!DailyGuard()); // tightening applies
 fresh();assert(DailyGuard());pnl=100;positions=2;close_ok=false;assert(!DailyGuard());
 now=180000;period=172800;next=259200;reference_time=180000;pnl=0;
 assert(!DailyGuard());assert(DailyGet("day")==86400); // failed liquidation blocks rollover
 close_ok=true;assert(!DailyGuard());assert(positions==0);assert(DailyGuard());
 fresh();assert(DailyGuard());pnl=100;assert(!DailyGuard());pnl=0;
 now=180000;period=172800;next=259200;reference_time=100000;assert(!DailyGuard()); // holiday/no fresh reference tick
 reference_time=180000;assert(DailyGuard());
 fresh();assert(DailyGuard());connected=false;assert(!DailyGuard());connected=true;
 history_ok=false;assert(!DailyGuard());history_ok=true;clock_ok=false;assert(!DailyGuard());
 fresh();storage_ok=false;assert(!DailyGuard());
 fresh();InpDailyLossUSD=InpDailyProfitUSD=0;assert(DailyGuard());assert(!GlobalVariableCheck(DailyKey("day")));
 fresh();assert(DailyGuard());data[DailyKey("mutex")]=now+20;assert(!DailyGuard()); // other chart lease
 fresh();assert(DailyGuard());data.erase(DailyKey("loss"));assert(!DailyGuard()); // incomplete snapshot
 std::cout<<"DailyGuard: limites, persistencia, isolamento, reinicio, liquidacao, sessoes e falhas OK.\n";
}
'''
with tempfile.TemporaryDirectory() as td:
 source=Path(td)/'guard.cpp'; binary=Path(td)/'guard'
 source.write_text(shim+'\n'+body('DailyGuard')+'\n'+tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(source),'-o',str(binary)],check=True)
 subprocess.run([str(binary)],check=True)
print('Teste da logica extraida com APIs simuladas; nao substitui compilacao e teste no MT5.')
# Exercise the actual session-calendar functions with deterministic broker schedules.
def function(name, returns='bool'):
 start=s.index(returns+' '+name+'('); opening=s.index('{',start); level=1; end=opening+1
 while level:
  if s[end]=='{': level+=1
  elif s[end]=='}': level-=1
  end+=1
 return s[start:end]
clock_shim=shim.replace('bool DailyClock(bool,datetime,datetime& p,datetime& n){p=period;n=next;return clock_ok;}','')
clock_shim+=r'''
#include <ctime>
struct MqlDateTime {int year,mon,day,hour,min,sec,day_of_week;};
using ENUM_DAY_OF_WEEK=int;
bool TimeToStruct(datetime t,MqlDateTime& d){time_t n=t;tm a=*gmtime(&n);d={a.tm_year+1900,a.tm_mon+1,a.tm_mday,a.tm_hour,a.tm_min,a.tm_sec,a.tm_wday};return true;}
datetime StructToTime(MqlDateTime d){tm a={};a.tm_year=d.year-1900;a.tm_mon=d.mon-1;a.tm_mday=d.day;a.tm_hour=d.hour;a.tm_min=d.min;a.tm_sec=d.sec;return timegm(&a);}
bool SymbolInfoSessionTrade(string symbol,int weekday,unsigned index,datetime& from,datetime& to){
 if(symbol=="NONE")return false;
 if(symbol=="BTCUSD"){if(index>0)return false;from=0;to=86400;return true;}
 if(weekday==0||weekday==6||index>1)return false;
 from=index==0?34200:46800;to=index==0?43200:61200;return true;
}
bool SymbolSelect(string,bool){return true;}
int SymbolsTotal(bool){return 1;}
string SymbolName(int,bool){return "EURUSD";}
datetime stamp(int day,int hour,int minute=0){return StructToTime({2026,10,day,hour,minute,0,0});}
'''
clock_tests=r'''
int main(){
 datetime p,n;
 daily_session_symbol="";InpDailyAutoSession=true;_Symbol="EURUSD";
 assert(DailyClock(false,stamp(16,18),p,n));assert(p==stamp(16,9,30));assert(n==stamp(19,9,30));
 assert(DailyClock(false,stamp(19,8),p,n));assert(p==stamp(16,9,30));assert(n==stamp(19,9,30));
 assert(DailyClock(false,stamp(19,10),p,n));assert(p==stamp(19,9,30));assert(n==stamp(20,9,30));
 assert(DailyClock(false,stamp(19,14),p,n));assert(p==stamp(19,9,30));assert(n==stamp(20,9,30)); // lunch does not reset
 daily_session_symbol="";_Symbol="BTCUSD";
 assert(DailyClock(false,stamp(17,15),p,n));assert(p==stamp(17,0));assert(n==stamp(18,0)); // crypto weekend
 daily_session_symbol="";_Symbol="NONE";assert(!DailyClock(false,stamp(19,10),p,n));
 InpDailyAutoSession=false;InpDailyResetHour=9;InpDailyResetMinute=0;InpDailyWeekdaysOnly=true;
 assert(DailyClock(false,stamp(19,8),p,n));assert(p==stamp(16,9));assert(n==stamp(19,9));
 std::cout<<"Calendario extraido: abertura, fim de semana, pausa intradiaria, cripto e ausencia de sessoes OK.\n";
}
'''
with tempfile.TemporaryDirectory() as td:
 source=Path(td)/'clock.cpp'; binary=Path(td)/'clock'
 source.write_text(clock_shim+'\n'+function('DailyPeriod','datetime')+'\n'+function('SessionOpening')+'\n'+function('DailyClock')+'\n'+clock_tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(source),'-o',str(binary)],check=True)
 subprocess.run([str(binary)],check=True)
# Verify the actual account-result calculation, including costs and funding exclusion.
pnl_shim=shim.replace('bool DailyHistory(datetime,datetime,double& result){result=pnl;return history_ok;}','')
pnl_shim+=r'''
#include <vector>
using ENUM_DEAL_TYPE=int;
const int DEAL_TYPE_BALANCE=0,DEAL_TYPE_CREDIT=1,DEAL_TYPE_BONUS=2,DEAL_TYPE_CORRECTION=3,DEAL_TYPE=4;
const int DEAL_PROFIT=5,DEAL_COMMISSION=6,DEAL_SWAP=7,DEAL_FEE=8,POSITION_PROFIT=9,POSITION_SWAP=10;
struct Deal{datetime date;int kind;double profit,commission,swap,fee;};
std::vector<Deal> deals,selected;
std::vector<double> floats,swaps;
int selected_position=0;
bool HistorySelect(datetime a,datetime b){if(!history_ok)return false;selected.clear();for(auto d:deals)if(d.date>=a&&d.date<=b)selected.push_back(d);return true;}
int HistoryDealsTotal(){return selected.size();}
ulong HistoryDealGetTicket(int i){return i+1;}
long HistoryDealGetInteger(ulong t,int){return selected[t-1].kind;}
double HistoryDealGetDouble(ulong t,int field){auto d=selected[t-1];switch(field){case DEAL_PROFIT:return d.profit;case DEAL_COMMISSION:return d.commission;case DEAL_SWAP:return d.swap;default:return d.fee;}}
ulong PositionGetTicket(int i){selected_position=i;return i+1;}
double PositionGetDouble(int field){return field==POSITION_PROFIT?floats[selected_position]:swaps[selected_position];}
'''
pnl_tests=r'''
int main(){
 double value;
 positions=1;floats={10};swaps={-1};
 deals={{90,9,999,0,0,0},{100,9,50,-2,-3,-1},{101,DEAL_TYPE_BALANCE,1000,0,0,0},{102,DEAL_TYPE_CREDIT,200,0,0,0},
        {103,DEAL_TYPE_BONUS,100,0,0,0},{104,DEAL_TYPE_CORRECTION,100,0,0,0},{105,9,-2,0,0,0},{120,9,999,0,0,0}};
 assert(DailyHistory(100,110,value));assert(value==51); // realized 42 plus floating 9; funding excluded
 positions=2;floats={-50,-70};swaps={-1,-2};deals.clear();
 assert(DailyHistory(100,110,value));assert(value==-123); // entire account floating included
 history_ok=false;assert(!DailyHistory(100,110,value));
 std::cout<<"Resultado extraido: operacoes da conta, custos, flutuante e exclusao de aportes OK.\n";
}
'''
with tempfile.TemporaryDirectory() as td:
 source=Path(td)/'pnl.cpp'; binary=Path(td)/'pnl'
 source.write_text(pnl_shim+'\n'+function('DailyHistory')+'\n'+pnl_tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(source),'-o',str(binary)],check=True)
 subprocess.run([str(binary)],check=True)

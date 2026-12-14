"""Testes de funcoes reais com APIs simuladas; nao executam ordens no MT5."""
from pathlib import Path
import subprocess,tempfile
s=(Path(__file__).resolve().parents[1]/'BoletaRisco.mq5').read_text()
def fun(name,returns):
 start=s.index(returns+' '+name+'(');i=s.index('{',start)+1;depth=1
 while depth:
  if s[i]=='{':depth+=1
  elif s[i]=='}':depth-=1
  i+=1
 return s[start:i]
def run(code):
 with tempfile.TemporaryDirectory() as td:
  p=Path(td)/'t.cpp';p.write_text(code);exe=Path(td)/'t'
  subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p),'-o',str(exe)],check=True)
  subprocess.run([str(exe)],check=True)
shim=r'''
#include <string>
#include <map>
#include <cmath>
#include <cassert>
#include <iostream>
using string=std::string;using ulong=unsigned long;using datetime=long long;using ENUM_ORDER_TYPE_TIME=int;
const int OBJPROP_PRICE=1,SYMBOL_TRADE_TICK_SIZE=2,ORDER_SYMBOL=3,POSITION_SYMBOL=4,ORDER_SL=5,ORDER_TP=6,POSITION_SL=7,POSITION_TP=8,
 ORDER_PRICE_OPEN=9,ORDER_TYPE_TIME=10,ORDER_TIME_EXPIRATION=11,ORDER_PRICE_STOPLIMIT=12;
string _Symbol="EURUSD",graph_drag_object="",last_status;bool busy=false,ready=true,in_scope=true,position_exists=true,order_exists=true,broker_ok=true;
double sl=1.097,tp=1.106,entry=1.101,stoplimit=1.1005,volume=.15;int requests=0;ulong chosen=0;
std::map<string,double> objects;
int StringFind(string s,string q){auto n=s.find(q);return n==string::npos?-1:(int)n;}
int StringLen(string s){return s.size();}
string StringSubstr(string s,int from,int n=-1){return s.substr(from,n<0?string::npos:n);}
long long StringToInteger(string s){try{return std::stoll(s);}catch(...){return 0;}}
string Name(string s){return "BR_"+s;}
bool TradingReady(){return ready;}
double TickRound(double a){return std::round(a*1e5)/1e5;}
double MathAbs(double a){return std::abs(a);}
double ObjectGetDouble(int,string name,int){return objects[name];}
double SymbolInfoDouble(string,int){return .00001;}
bool PositionSelectByTicket(ulong ticket){chosen=ticket;return position_exists;}
bool OrderSelect(ulong ticket){chosen=ticket;return order_exists;}
string PositionGetString(int){return _Symbol;}string OrderGetString(int){return _Symbol;}
bool SelectedPositionInScope(){return in_scope;}bool SelectedOrderInScope(){return in_scope;}
double PositionGetDouble(int prop){return prop==POSITION_SL?sl:tp;}
double OrderGetDouble(int prop){if(prop==ORDER_SL)return sl;if(prop==ORDER_TP)return tp;if(prop==ORDER_PRICE_OPEN)return entry;return stoplimit;}
long long OrderGetInteger(int prop){return prop==ORDER_TYPE_TIME?2:123456;}
void Status(string message,bool=false){last_status=message;}
struct Trade{
 bool PositionModify(ulong ticket,double a,double b){assert(ticket==chosen);requests++;if(broker_ok){sl=a;tp=b;}return broker_ok;}
 bool OrderModify(ulong ticket,double p,double a,double b,int kind,datetime expiration,double limit){
  assert(ticket==chosen&&p==entry&&kind==2&&expiration==123456&&limit==stoplimit);requests++;if(broker_ok){sl=a;tp=b;}return broker_ok;}
 string ResultRetcodeDescription(){return "broker mock";}
}trade;
bool TradeResultOK(bool b){return b&&broker_ok;}
'''
tests=r'''
int main(){
 bool pending,stop;ulong ticket;
 assert(ParseTradeLine("BR_chart_pos_42_sl_line",pending,ticket,stop)&&!pending&&ticket==42&&stop);
 assert(ParseTradeLine("BR_chart_ord_55_tp_line",pending,ticket,stop)&&pending&&ticket==55&&!stop);
 assert(!ParseTradeLine("BR_chart_pos_42_entry_line",pending,ticket,stop));
 assert(!ParseTradeLine("BR_chart_preview_sl_line",pending,ticket,stop));
 string pos=Name("chart_pos_42_sl_line");objects[pos]=1.099;assert(ApplyLiveTradeDrag(pos));assert(sl==1.099&&tp==1.106&&volume==.15&&requests==1);
 assert(ApplyLiveTradeDrag(pos));assert(requests==1); // no duplicate request after acknowledgement
 string target=Name("chart_pos_42_tp_line");objects[target]=1.108;assert(ApplyLiveTradeDrag(target));assert(tp==1.108&&sl==1.099&&volume==.15);
 string order=Name("chart_ord_55_sl_line");objects[order]=1.098;assert(ApplyLiveTradeDrag(order));assert(sl==1.098&&volume==.15); // entry, expiry and stop-limit asserted by mock
 broker_ok=false;objects[order]=1.102;int prior=requests;assert(!ApplyLiveTradeDrag(order));assert(requests==prior+1&&sl==1.098&&volume==.15);
 broker_ok=true;in_scope=false;prior=requests;assert(!ApplyLiveTradeDrag(pos));assert(requests==prior);
 in_scope=true;position_exists=false;assert(!ApplyLiveTradeDrag(pos));assert(requests==prior);
 position_exists=true;ready=false;assert(!ApplyLiveTradeDrag(pos));assert(requests==prior);
 ready=true;busy=true;assert(!ApplyLiveTradeDrag(pos));assert(requests==prior);
 std::cout<<"Arraste real extraido: SL/TP por ticket, volume/entrada/expiracao preservados, rejeicao, escopo e duplicatas OK.\n";
}
'''
run(shim+'\n'+fun('ParseTradeLine','bool')+'\n'+fun('ApplyLiveTradeDrag','bool')+'\n'+tests)
toggle=r'''
#include <string>
#include <vector>
#include <algorithm>
#include <cassert>
#include <iostream>
using string=std::string;
const int CHART_SHOW_TRADE_LEVELS=1;
std::vector<string> graph_seen,graph_edit_names;std::vector<double> graph_edit_prices;std::vector<int> graph_edit_badge_y;
std::vector<string> objects;
string armed="",graph_drag_object="",status,caption;
bool graph_preview_valid=true,graph_visible=true,chart_old_trade_levels=true,native_levels=true;
double risk=50,target=100,stop_price=1.097,live_volume=.15;int live_orders=2;
string Name(string s){return "BR_"+s;}
int ObjectsTotal(int){return objects.size();}
string ObjectName(int,int i){return objects[i];}
int StringFind(string s,string q){auto n=s.find(q);return n==string::npos?-1:(int)n;}
int ObjectFind(int,string s){auto i=std::find(objects.begin(),objects.end(),s);return i==objects.end()?-1:i-objects.begin();}
void ObjectDelete(int,string s){objects.erase(std::remove(objects.begin(),objects.end(),s),objects.end());}
template<class T> void ArrayResize(std::vector<T>& a,int size){a.resize(size);}
void GraphDeleteStale(){objects.erase(std::remove_if(objects.begin(),objects.end(),[](string s){return s.find("BR_chart_")==0;}),objects.end());}
void ChartSetInteger(int,int,bool b){native_levels=b;}
void SetText(string,string value){caption=value;}
void Status(string s){status=s;}
void SyncStopLine(bool){objects.push_back(Name("stopline"));}
'''
toggle_tests=r'''
int main(){
 objects={"BR_chart_pos_42_sl_line","BR_chart_pos_42_tp_line","other_indicator"};
 assert(GraphHasDrawings());ToggleTradeLines();assert(!graph_visible&&native_levels&&!GraphHasDrawings()); // 2.14: linhas do MT5 ficam
 assert(objects.size()==1&&objects[0]=="other_indicator");assert(live_orders==2&&live_volume==.15&&risk==50&&target==100&&stop_price==1.097);
 ToggleTradeLines();assert(graph_visible&&native_levels&&GraphHasDrawings());assert(live_orders==2&&live_volume==.15);
 ToggleTradeLines();assert(!graph_visible&&!GraphHasDrawings()&&native_levels);
 // Grafico do usuario com os niveis do MT5 desligados: ocultar mostra os do MT5, mostrar devolve a escolha dele.
 chart_old_trade_levels=false;ToggleTradeLines();assert(graph_visible&&!native_levels);ToggleTradeLines();assert(!graph_visible&&native_levels);
 std::cout<<"Mostrar/ocultar extraido: alternancia, desenhos isolados e ordens/protecoes preservadas OK.\n";
}
'''
run(toggle+'\n'+fun('GraphHasDrawings','bool')+'\n'+fun('ToggleTradeLines','void')+'\n'+toggle_tests)
print('APIs simuladas; validacao de mouse e servidor MT5 ainda necessaria.')
geometry=r'''
#include <string>
#include <vector>
#include <map>
#include <cmath>
#include <cassert>
#include <iostream>
using string=std::string;using datetime=long long;
string _Symbol="EURUSD";int _Period=5;
const int OBJPROP_YDISTANCE=1,OBJPROP_PRICE=2,CHART_WIDTH_IN_PIXELS=3;
std::vector<string> graph_edit_names={"BR_chart_preview_sl_line"};
std::vector<double> graph_edit_prices={1.1};std::vector<int> graph_edit_badge_y={900};
std::map<string,int> y_values={{"BR_chart_preview_sl_badge",900}};
std::map<string,double> prices={{"BR_chart_preview_sl_line",1.1}};
bool conversion_ok=true;int conversion_window=0;
template<class T> int ArraySize(std::vector<T>& v){return v.size();}
int StringLen(string s){return s.size();}string StringSubstr(string s,int from,int len=-1){return s.substr(from,len<0?string::npos:len);}
int ObjectFind(int,string s){return y_values.count(s)?0:-1;}
long ObjectGetInteger(int,string s,int){return y_values[s];}
datetime iTime(string,int,int){return 1;}
long ChartGetInteger(int,int){return 2000;}
bool ChartTimePriceToXY(int,int,datetime,double price,int& x,int& y){x=1500;y=std::lround((1.2-price)*10000);return true;}
bool ChartXYToTimePrice(int,int,int y,int& window,datetime& time,double& price){window=conversion_window;time=1;price=1.2-y/10000.0;return conversion_ok;}
bool ObjectSetDouble(int,string s,int,double value){prices[s]=value;return true;}
double TickRound(double a){return std::round(a*1e5)/1e5;}
'''
geotests=r'''
int main(){
 assert(!SyncDraggedBadge(0));y_values["BR_chart_preview_sl_badge"]=920;assert(SyncDraggedBadge(0));assert(std::abs(prices[graph_edit_names[0]]-1.098)<1e-8);
 assert(SyncDraggedBadge(0));assert(std::abs(prices[graph_edit_names[0]]-1.098)<1e-8); // no accumulating pixel offset
 assert(GraphDraggedLine("BR_chart_preview_sl_badge")==graph_edit_names[0]);assert(GraphDraggedLine(graph_edit_names[0])==graph_edit_names[0]);
 assert(GraphDraggedLine("other_indicator")=="");conversion_ok=false;assert(!SyncDraggedBadge(0));conversion_ok=true;conversion_window=1;assert(!SyncDraggedBadge(0));
 conversion_window=0;graph_edit_badge_y[0]=-1;assert(!SyncDraggedBadge(0));assert(!SyncDraggedBadge(-1));
 std::cout<<"Etiqueta arrastavel: pixels convertidos em preco, deslocamento sem acumulo e janela principal OK.\n";
}
'''
run(geometry+'\n'+fun('SyncDraggedBadge','bool')+'\n'+fun('GraphDraggedLine','string')+'\n'+geotests)

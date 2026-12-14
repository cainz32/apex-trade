"""Exercita o dimensionamento e as mudancas por arraste extraidos do fonte.
APIs do MT5 sao simuladas: isto nao executa o terminal nem testa o mouse real.
"""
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
shim=r'''
#include <string>
#include <map>
#include <vector>
#include <cmath>
#include <sstream>
#include <iomanip>
#include <cassert>
#include <iostream>
using string=std::string;using ENUM_ORDER_TYPE=int;
const int ORDER_TYPE_BUY=0,ORDER_TYPE_SELL=1,ORDER_TYPE_BUY_LIMIT=2,ORDER_TYPE_SELL_LIMIT=3,ORDER_TYPE_BUY_STOP=4,ORDER_TYPE_SELL_STOP=5;
const int SYMBOL_TRADE_TICK_SIZE=1,SYMBOL_VOLUME_MIN=2,SYMBOL_VOLUME_MAX=3,SYMBOL_VOLUME_STEP=4,SYMBOL_TRADE_STOPS_LEVEL=5,ACCOUNT_CURRENCY=1,ACCOUNT_MARGIN_FREE=2,ACCOUNT_BALANCE=3;
#include <cstdio>
template<class... A> std::string StringFormat(const char* f,A... a){char b[256];snprintf(b,sizeof b,f,a...);return b;}
const int OBJPROP_PRICE=1,OBJPROP_TEXT=2;
struct QuotePlan{int type;bool buy;double entry,sl,tp,volume,budget,loss,margin,reward;};
struct MqlTick{double ask=1.10020,bid=1.10000;};
QuotePlan graph_preview;bool graph_preview_valid=true,busy=false,chart_mouse_down=false,graph_visible=true;
string graph_drag_object="";double graph_drag_price=0;unsigned long graph_drag_changed=0,fake_ticks=1000;
std::vector<string> graph_edit_names;std::vector<double> graph_edit_prices;
unsigned long GetTickCount64(){return fake_ticks;}
template<class T> int ArraySize(std::vector<T>& v){return v.size();}
void Refresh(){}
bool SyncDraggedBadge(int){return false;}
bool ApplyPreviewDrag(string);
bool ApplyGraphDrag(string name){return ApplyPreviewDrag(name);}
double graph_preview_sl_seen=0,graph_preview_tp_seen=0,tester_stop_snapshot=0;
// 2.09+: ordem do Apex por lote fixo e sem alvo (a boleta manual usa os padroes abaixo).
double apex_fixed_lot=0;bool apex_no_tp=false;
string _Symbol="EURUSD",armed="";int _Digits=5;double _Point=.00001,InpFreeMarginReservePercent=10,InpCommissionPerLotUSD=0,InpMaxRiskPercent=5;bool risk_percent=false;
std::map<string,string> fields;std::map<string,double> objects;string last_status;
void ZeroMemory(QuotePlan& p){p={};}
double MathAbs(double d){return std::abs(d);}double MathMax(double a,double b){return std::fmax(a,b);}double MathMin(double a,double b){return std::fmin(a,b);}double MathFloor(double a){return std::floor(a);}
double NormalizeDouble(double a,int digits){double n=std::pow(10,digits);return std::round(a*n)/n;}
double TickRound(double d){return NormalizeDouble(d,5);}
string DoubleToString(double a,int digits){std::ostringstream o;o<<std::fixed<<std::setprecision(digits)<<a;return o.str();}
string Name(string s){return s;}
string AccountInfoString(int){return "USD";}double AccountInfoDouble(int){return 10000;}
double SymbolInfoDouble(string,int which){switch(which){case SYMBOL_TRADE_TICK_SIZE:return .00001;case SYMBOL_VOLUME_MAX:return 100;default:return .01;}}
long SymbolInfoInteger(string,int){return 0;}
bool SymbolInfoTick(string,MqlTick& tick){tick={};return true;}
bool Number(string key,double& v){try{v=std::stod(fields[key]);return true;}catch(...){return false;}}
bool OrderCalcProfit(int side,string,double volume,double entry,double exit,double& out){out=(side==ORDER_TYPE_BUY?1:-1)*(exit-entry)*volume*100000;return true;}
bool OrderCalcMargin(int,string,double volume,double entry,double& out){out=volume*100000*entry/100;return true;}
string ObjectGetString(int,string key,int){return fields[key];}
double ObjectGetDouble(int,string key,int){return objects[key];}
int ObjectFind(int,string key){return objects.count(key)?0:-1;}
void ObjectSetDouble(int,string key,int,double value){objects[key]=value;}
void SetText(string key,string value){fields[key]=value;}
void Status(string message,bool=false){last_status=message;}
void SyncStopLine(){graph_preview_valid=false;}
'''
setup=r'''
void snapshot(){string why;assert(PreviewPlan(graph_preview,why));graph_preview_valid=true;
 graph_preview_sl_seen=graph_preview.sl;graph_preview_tp_seen=graph_preview.tp;
 objects["chart_preview_sl_line"]=graph_preview.sl;objects["chart_preview_tp_line"]=graph_preview.tp;
 graph_edit_names={"chart_preview_sl_line","chart_preview_tp_line"};graph_edit_prices={graph_preview.sl,graph_preview.tp};}
void fresh(){fields={{"risk","50"},{"target","100"},{"stop","1.09720"},{"entry","0"}};objects.clear();busy=chart_mouse_down=false;graph_drag_object="";fake_ticks=1000;snapshot();}
bool near(double a,double b){return std::abs(a-b)<.0000001;}
int main(){
 fresh();assert(near(graph_preview.volume,.16));assert(near(graph_preview.loss,48));
 { // risco em % do saldo (saldo simulado: 10000): 0.5% equivale a US$ 50
   QuotePlan q;string w;risk_percent=true;fields["risk"]="0.5";assert(PreviewPlan(q,w));assert(near(q.budget,50)&&near(q.volume,.16)&&near(q.loss,48));
   fields["risk"]="6";assert(!PreviewPlan(q,w));assert(w.find("teto")!=std::string::npos); // acima do teto de 5%
   InpMaxRiskPercent=0;fields["risk"]="6";assert(PreviewPlan(q,w));assert(near(q.budget,600)); // sem teto
   InpMaxRiskPercent=5;risk_percent=false;fields["risk"]="50";assert(PreviewPlan(q,w));assert(near(q.budget,50)); // modo US$ intacto
 }
 objects["chart_preview_sl_line"]=1.0942;assert(ApplyPreviewDrag("chart_preview_sl_line"));
 QuotePlan p;string why;assert(PreviewPlan(p,why));assert(near(p.volume,.08)&&near(p.loss,48));assert(fields["risk"]=="50"&&fields["target"]=="100"); // farther stop lowers volume
 snapshot();objects["chart_preview_sl_line"]=1.0982;assert(ApplyPreviewDrag("chart_preview_sl_line"));assert(PreviewPlan(p,why));assert(near(p.volume,.25)&&near(p.loss,50)); // closer stop increases volume
 fresh();objects["chart_preview_tp_line"]=1.10320;assert(ApplyPreviewDrag("chart_preview_tp_line"));assert(fields["target"]=="48.00");assert(PreviewPlan(p,why));assert(near(p.volume,.16));assert(near(p.tp,1.10320));
 fresh();objects["chart_preview_sl_line"]=1.101;assert(ApplyPreviewDrag("chart_preview_sl_line"));assert(PreviewPlan(p,why));assert(!p.buy&&p.tp<p.entry&&p.loss<=50.0000001);assert(fields["risk"]=="50"&&fields["target"]=="100");
 snapshot();objects["chart_preview_sl_line"]=1.0972;assert(ApplyPreviewDrag("chart_preview_sl_line"));assert(PreviewPlan(p,why));assert(p.buy&&p.tp>p.entry&&p.loss<=50.0000001);assert(fields["risk"]=="50"&&fields["target"]=="100"); // back to buy, no order sent
 fresh();objects["chart_preview_sl_line"]=1.1001;assert(!ApplyPreviewDrag("chart_preview_sl_line"));assert(fields["stop"]=="1.09720"); // inside spread: rollback
 fresh();objects["chart_preview_tp_line"]=1.099;assert(!ApplyPreviewDrag("chart_preview_tp_line"));assert(fields["target"]=="100");
 fresh();objects["chart_preview_sl_line"]=1.0;fields["risk"]=".01";assert(!ApplyPreviewDrag("chart_preview_sl_line"));assert(fields["stop"]=="1.09720"); // lot minimum rejection rolls back
 fresh();graph_preview_valid=false;objects["chart_preview_sl_line"]=1.0942;assert(!ApplyPreviewDrag("chart_preview_sl_line"));assert(fields["stop"]=="1.09720"); // active-position graph is not an editable preview
 fresh();objects["chart_preview_sl_line"]=1.0942;chart_mouse_down=true;PollGraphDrags();assert(fields["stop"]=="1.09720");chart_mouse_down=false;PollGraphDrags();assert(fields["stop"]=="1.09720");
 fake_ticks+=499;PollGraphDrags();assert(fields["stop"]=="1.09720");fake_ticks+=1;PollGraphDrags();assert(fields["stop"]=="1.09420");
 fresh();fields["stop"]="1.10300";snapshot();assert(!graph_preview.buy);objects["chart_preview_sl_line"]=1.106;assert(ApplyPreviewDrag("chart_preview_sl_line"));assert(PreviewPlan(p,why));assert(!p.buy&&near(p.volume,.08)&&near(p.loss,48));
 snapshot();objects["chart_preview_tp_line"]=1.097;assert(ApplyPreviewDrag("chart_preview_tp_line"));assert(fields["target"]=="24.00");
 fresh();fields["entry"]="1.09900";snapshot();assert(graph_preview.type==ORDER_TYPE_BUY_LIMIT);
 objects["chart_preview_sl_line"]=1.102;assert(ApplyPreviewDrag("chart_preview_sl_line"));assert(PreviewPlan(p,why));assert(p.type==ORDER_TYPE_SELL_STOP&&p.tp<p.entry); // pending flip
 snapshot();objects["chart_preview_sl_line"]=1.097;assert(ApplyPreviewDrag("chart_preview_sl_line"));assert(PreviewPlan(p,why));assert(p.type==ORDER_TYPE_BUY_LIMIT);
 fresh();fields["entry"]="1.10300";snapshot();assert(graph_preview.type==ORDER_TYPE_BUY_STOP);
 objects["chart_preview_sl_line"]=1.106;assert(ApplyPreviewDrag("chart_preview_sl_line"));assert(PreviewPlan(p,why));assert(p.type==ORDER_TYPE_SELL_LIMIT&&p.tp<p.entry);
 assert(fields["risk"]=="50"&&fields["target"]=="100");
 std::cout<<"Arraste extraido: stop distante/proximo, compras/vendas, lote, alvo USD, rejeicao e protecao do arraste OK.\n";
}
'''
functions=['DollarTarget','MakePlan','PreviewPlan','GraphProfit','ApplyPreviewDrag','PollGraphDrags']
code=shim+'\n'+fun('RiskBudget','double')+'\n'+'\n'.join(fun(f,'void' if f=='PollGraphDrags' else 'bool') for f in functions)+'\n'+setup
with tempfile.TemporaryDirectory() as td:
 p=Path(td)/'test.cpp';p.write_text(code);binary=Path(td)/'test'
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p),'-o',str(binary)],check=True)
 subprocess.run([str(binary)],check=True)
print('APIs simuladas; compilacao MetaEditor e validacao do arraste no MT5 ainda necessarias.')
# Exercise the actual margin policy over different chart widths.
layout_shim=r'''
#include <cmath>
#include <cassert>
#include <iostream>
bool InpReserveRightMargin=true,InpChartTradeLines=true,shift=false;
int screen_width=2000,calls=0;
double percent=0;
const int CHART_WIDTH_IN_PIXELS=1,CHART_SHIFT=2,CHART_SHIFT_SIZE=3;
double MathAbs(double n){return std::abs(n);}double MathMin(double a,double b){return std::fmin(a,b);}double MathMax(double a,double b){return std::fmax(a,b);}
long ChartGetInteger(int,int property){return property==CHART_WIDTH_IN_PIXELS?screen_width:shift;}
double ChartGetDouble(int,int){return percent;}
void ChartSetInteger(int,int,bool value){shift=value;++calls;}
void ChartSetDouble(int,int,double value){percent=value;++calls;}
'''
layout_tests=r'''
int main(){
 ApplyChartLayout();assert(shift&&percent==20);int before=calls;ApplyChartLayout();assert(calls==before);
 screen_width=1000;ApplyChartLayout();assert(percent==34);screen_width=820;ApplyChartLayout();assert(percent>41&&percent<42);
 screen_width=500;ApplyChartLayout();assert(percent==50);screen_width=0;before=calls;ApplyChartLayout();assert(calls==before);
 InpReserveRightMargin=false;screen_width=2000;ApplyChartLayout();assert(calls==before);
 InpReserveRightMargin=true;InpChartTradeLines=false;ApplyChartLayout();assert(calls==before);
 std::cout<<"Margem extraida: redimensionamento, limite de 50%, configuracao e ausencia de alteracoes repetidas OK.\n";
}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td)/'layout.cpp';p.write_text(layout_shim+'\n'+fun('ApplyChartLayout','void')+'\n'+layout_tests);binary=Path(td)/'layout'
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p),'-o',str(binary)],check=True)
 subprocess.run([str(binary)],check=True)

"""Testa funcoes extraidas do EA com graficos/mercado simulados; nao e teste no MT5."""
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
#include <vector>
#include <map>
#include <cmath>
#include <cstdio>
#include <cassert>
#include <iostream>
#include <sstream>
#include <iomanip>
using string=std::string;using color=int;
using ENUM_ORDER_TYPE=int;
const int ORDER_TYPE_BUY=0,ORDER_TYPE_SELL=1,ACCOUNT_CURRENCY=1;
const color clrLightSkyBlue=1,clrMediumSeaGreen=2,clrSalmon=3;
string _Symbol="EURUSD";double _Point=.00001;
double MathAbs(double v){return std::abs(v);}
string AccountInfoString(int){return "USD";}
string DoubleToString(double x,int digits){std::ostringstream o;o<<std::fixed<<std::setprecision(digits)<<x;return o.str();}
template<class... A> string StringFormat(const char* f,A... a){char b[512];snprintf(b,sizeof b,f,a...);return b;}
bool OrderCalcProfit(int side,string,double volume,double entry,double exit,double& out){out=(side==ORDER_TYPE_BUY?1:-1)*(exit-entry)*volume*100000;return true;}
struct Line{string key,caption;double price;};std::vector<Line> lines;
void GraphZone(string,double,double,color){}
bool light_chart=false;bool ChartIsLight(){return light_chart;}
void GraphLine(string key,double price,string caption,color,color,bool){lines.push_back({key,caption,price});}
'''
# Translate color literal syntax only; financial and label logic stays unchanged.
trade=fun('GraphTrade','void')
import re
trade=re.sub(r"C'\d+,\d+,\d+'",'0',trade)
tests=r'''
int main(){
 GraphTrade("pos","#1",true,.16,1.10020,1.09720,1.10645,true,false,32);
 assert(lines.size()==3);assert(lines[0].caption.find("+US$ 32.00")!=string::npos);
 assert(lines[1].caption.find("+US$ 100.00")!=string::npos);assert(lines[1].caption.find("625.0 pontos")!=string::npos);
 assert(lines[2].caption.find("-US$ 48.00")!=string::npos);assert(lines[2].caption.find("300.0 pontos")!=string::npos);
 lines.clear();GraphTrade("pos","#2",false,.16,1.1,1.103,1.09375,true,false,-16);
 assert(lines[0].caption.find("-US$ 16.00")!=string::npos);assert(lines[1].caption.find("+US$ 100.00")!=string::npos);
 assert(lines[2].caption.find("-US$ 48.00")!=string::npos);
 lines.clear();GraphTrade("p","",true,.16,1.1002,1.0972,1.10645,false,true);
 assert(lines.size()==3);for(auto l:lines)assert(l.caption.find("PREVIA")!=string::npos);
 assert(lines[0].caption.find("US$")==string::npos); // preview must not invent a floating result
 lines.clear();GraphTrade("ord","#3",true,.16,1.1002,1.0972,1.10645,false,false);
 assert(lines[0].caption.find("PENDENTE")!=string::npos);assert(lines[0].caption.find("US$")==string::npos);
 lines.clear();GraphTrade("be","#4",true,.16,1.1002,1.1002,1.10645,true,false,32);
 assert(lines[2].caption.find("US$ 0.00")!=string::npos);assert(lines[2].caption.find("-US$")==string::npos);
 lines.clear();GraphTrade("be","#5",true,.16,1.1002,1.1007,1.10645,true,false,32);
 assert(lines[2].caption.find("+US$ 8.00")!=string::npos);
 lines.clear();GraphTrade("bare","#6",true,.16,1.1002,0,0,true,false,0);assert(lines.size()==1);
 assert(MoneySigned(-.0000001,"US$")=="US$ 0.00");
 std::cout<<"Linhas: compra, venda, lucro flutuante, alvos, pontos, previa, pendente, BE e niveis ausentes OK.\n";
}
'''
def compile_run(code):
 with tempfile.TemporaryDirectory() as td:
  source=Path(td)/'test.cpp';binary=Path(td)/'test';source.write_text(code)
  subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(source),'-o',str(binary)],check=True)
  subprocess.run([str(binary)],check=True)
compile_run(shim+'\n'+fun('MoneySigned','string')+'\n'+fun('GraphProfit','bool')+'\n'+trade+'\n'+tests)
geometry=r'''
#include <vector>
#include <cmath>
#include <cassert>
#include <iostream>
std::vector<int> graph_label_y;
template<class T> int ArraySize(std::vector<T>& v){return v.size();}
template<class T> void ArrayResize(std::vector<T>& v,int n){v.resize(n);}
double MathAbs(double v){return std::abs(v);}
'''
geo_tests=r'''
int main(){
 int a=GraphBadgeSlot(300,800),b=GraphBadgeSlot(300,800),c=GraphBadgeSlot(301,800);
 assert(a==300);assert(std::abs(a-b)>=28);assert(std::abs(a-c)>=28);assert(std::abs(b-c)>=28);
 assert(GraphBadgeSlot(4,800)>=16);assert(GraphBadgeSlot(795,800)<=780);
 std::cout<<"Etiquetas: posicoes iguais/proximas e limites da tela OK.\n";
}
'''
compile_run(geometry+'\n'+fun('GraphBadgeSlot','int')+'\n'+geo_tests)
poll_shim=r'''
#include <string>
#include <map>
#include <vector>
#include <cassert>
#include <iostream>
using string=std::string;
const int MQL_TESTER=1,MQL_VISUAL_MODE=2,OBJPROP_STATE=1,OBJPROP_PRICE=2,CHARTEVENT_OBJECT_CLICK=1,OBJPROP_TIMEFRAMES=3,OBJ_NO_PERIODS=0;
bool panel_collapsed=false;
bool tester=true,visual=true,busy=false,tester_poll_logged=false;double tester_stop_snapshot=0,field=0,line=0;int _Digits=5;
std::map<string,bool> state;std::vector<string> actions;bool hasline=false;
bool MQLInfoInteger(int k){return k==MQL_TESTER?tester:visual;}
string Name(string s){return s;}
template<class... T> void Print(T... ){}
long ObjectGetInteger(int,string s,int prop){if(prop==OBJPROP_TIMEFRAMES)return 99;return state[s];}
void ObjectSetInteger(int,string s,int,bool v){state[s]=v;}
void OnChartEvent(int,int,int,string s){actions.push_back(s);}
bool Number(string,double& v){v=field;return true;}
void SyncStopLine(){hasline=field>0;line=field;}
int ObjectFind(int,string){return hasline?0:-1;}
double TickRound(double d){return d;}
double ObjectGetDouble(int,string,int){return line;}
string DoubleToString(double,int){return "mock";}
void SetText(string,string){field=line;}
void PollGraphDrags(){}
template<class T,unsigned long N> int ArraySize(T (&)[N]){return N;}
'''
poll_tests=r'''
int main(){
 tester=false;state["buy"]=true;PollVisualTester();assert(actions.empty());
 tester=true;visual=false;PollVisualTester();assert(actions.empty());
 visual=true;busy=true;PollVisualTester();assert(actions.empty());
 busy=false;state["sell"]=true;PollVisualTester();assert(actions.size()==1&&actions[0]=="buy");assert(!state["buy"]&&state["sell"]);
 PollVisualTester();assert(actions.size()==2&&actions[1]=="sell");PollVisualTester();assert(actions.size()==2);
 state["buy"]=true;OnTick();assert(actions.size()==3);PollVisualTester();OnTick();assert(actions.size()==3);
 panel_collapsed=true;state["buy"]=true;PollVisualTester();assert(actions.size()==3&&state["buy"]);
 state["collapse"]=true;PollVisualTester();assert(actions.size()==4&&actions.back()=="collapse");
 state["buy"]=false;panel_collapsed=false;
 field=1.1;PollVisualTester();assert(hasline&&line==1.1);line=1.09;PollVisualTester();assert(field==1.09);
 std::cout<<"Testador visual: leitura dos botoes, uma acao por ciclo e sincronizacao de stop OK.\n";
}
'''
compile_run(poll_shim+'\n'+fun('PollVisualTester','void')+'\n'+fun('OnTick','void')+'\n'+poll_tests)
print('Funcoes reais extraidas e APIs simuladas; teste no MT5 ainda necessario.')

# Deteccao real de fundo claro/escuro (cores MT5 sao BGR)
theme_shim=r'''
#include <cassert>
#include <iostream>
using color=int;const int CHART_COLOR_BACKGROUND=1;long bg_now=0;
long ChartGetInteger(int,int){return bg_now;}
'''
theme_tests=r'''
int main(){
 bg_now=0x000000;assert(!ChartIsLight());
 bg_now=0xFFFFFF;assert(ChartIsLight());
 bg_now=0x1E1E1E;assert(!ChartIsLight());
 bg_now=0xF0F0F0;assert(ChartIsLight());
 bg_now=0x0000FF;assert(!ChartIsLight());   // vermelho puro (BGR)
 bg_now=0xFF0000;assert(!ChartIsLight());   // azul puro (BGR)
 bg_now=0x00FFFF;assert(ChartIsLight());    // amarelo puro
 std::cout<<"Tema do grafico: fundo preto/escuro e branco/claro detectados corretamente OK.\n";}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'theme.cpp').write_text(theme_shim+fun('ChartIsLight','bool')+theme_tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'theme.cpp'),'-o',str(p/'theme')],check=True)
 subprocess.run([str(p/'theme')],check=True)

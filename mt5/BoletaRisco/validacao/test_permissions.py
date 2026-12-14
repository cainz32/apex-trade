"""Extrai diagnostico e verificacoes de permissao reais. APIs simuladas; sem MT5."""
from pathlib import Path
import subprocess,tempfile
s=(Path(__file__).resolve().parents[1]/'BoletaRisco.mq5').read_text()
def extract(name,returns):
 a=s.index(returns+' '+name+'(');b=s.index('{',a)+1;depth=1
 while depth:
  if s[b]=='{':depth+=1
  elif s[b]=='}':depth-=1
  b+=1
 return s[a:b]
shim=r'''
#include <string>
#include <cstdio>
#include <cassert>
#include <iostream>
using string=std::string;
const int MQL_TESTER=1,MQL_TRADE_ALLOWED=2,TERMINAL_CONNECTED=1,TERMINAL_TRADE_ALLOWED=2,ACCOUNT_TRADE_ALLOWED=1,ACCOUNT_TRADE_EXPERT=2;
bool tester=false,connected=true,terminal_allowed=true,ea_allowed=true,account_allowed=true,expert_allowed=true;
string permission_snapshot="",last_status="";bool last_error=false;int reports=0,status_calls=0;
long MQLInfoInteger(int key){return key==MQL_TESTER?tester:ea_allowed;}
long TerminalInfoInteger(int key){return key==TERMINAL_CONNECTED?connected:terminal_allowed;}
long AccountInfoInteger(int key){return key==ACCOUNT_TRADE_ALLOWED?account_allowed:expert_allowed;}
void Status(string s,bool error=false){last_status=s;last_error=error;status_calls++;}
template<class... T> string StringFormat(const char* fmt,T... args){char b[256];snprintf(b,sizeof b,fmt,args...);return b;}
template<class... T> void PrintFormat(const char*,T...){reports++;}
'''
tests=r'''
void reset(){tester=false;connected=terminal_allowed=ea_allowed=account_allowed=expert_allowed=true;permission_snapshot="";last_status="";reports=status_calls=0;}
int main(){
 reset();assert(TradingReady());PermissionDiagnostic(true);assert(reports==1);assert(status_calls==0);PermissionDiagnostic();assert(reports==1);
 connected=false;assert(TradingBlockReason()=="Terminal desconectado.");assert(!TradingReady());PermissionDiagnostic();assert(reports==2);PermissionDiagnostic();assert(reports==2);
 reset();terminal_allowed=false;assert(TradingBlockReason()=="Algo Trading desligado neste MT5.");assert(!TradingReady());
 reset();ea_allowed=false;assert(TradingBlockReason()=="Permissao de EA desativada neste grafico.");assert(!TradingReady());
 reset();account_allowed=false;assert(TradingBlockReason()=="Conta sem permissao para negociar.");assert(!TradingReady());
 reset();expert_allowed=false;assert(TradingBlockReason()=="Conta sem permissao de negociacao por EA.");assert(!TradingReady());PermissionDiagnostic(true);assert(last_error);expert_allowed=true;PermissionDiagnostic();assert(!last_error);assert(last_status.find("Nenhuma ordem enviada")!=string::npos);
 reset();tester=true;connected=terminal_allowed=false;assert(TradingReady());ea_allowed=false;assert(!TradingReady());
 std::cout<<"Permissoes extraidas: cinco causas, recuperacao, ausencia de log repetido e comportamento do testador OK.\n";
}
'''
code=shim+extract('TradingBlockReason','string')+extract('TradingReady','bool')+extract('PermissionDiagnostic','void')+tests
assert 'OrderSend(' not in code and 'PositionClose(' not in code
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'test.cpp').write_text(code)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'test.cpp'),'-o',str(p/'test')],check=True)
 subprocess.run([str(p/'test')],check=True)

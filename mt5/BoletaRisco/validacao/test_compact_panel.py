"""Extrai TogglePanel e verifica preservacao de campos/desenhos com APIs simuladas."""
from pathlib import Path
import subprocess,tempfile
s=(Path(__file__).resolve().parents[1]/'BoletaRisco.mq5').read_text()
a=s.index('void TogglePanel(');b=s.index('{',a)+1;depth=1
while depth:
 if s[b]=='{':depth+=1
 elif s[b]=='}':depth-=1
 b+=1
f=s[a:b]
shim=r'''
#include <string>
#include <vector>
#include <map>
#include <cassert>
#include <iostream>
using string=std::string;using ENUM_OBJECT=int;
const int OBJPROP_TIMEFRAMES=1,OBJPROP_TYPE=2,OBJ_BUTTON=3,OBJPROP_STATE=4,OBJPROP_YSIZE=5,OBJ_ALL_PERIODS=99,OBJ_NO_PERIODS=0;
const int PANEL_H=469;bool panel_collapsed=false;string armed="encerrar";unsigned long armed_until=500;
std::vector<string> panel_keys={"title","headerpnl","collapse","risk","target","stop","entry","buy","close"};
std::map<string,std::map<int,long>> props;std::map<string,string> texts;
string Name(string n){return n;}
int ArraySize(std::vector<string>& a){return a.size();}
long ObjectGetInteger(int,string n,int prop){return props[n][prop];}
void ObjectSetInteger(int,string n,int prop,long val){props[n][prop]=val;}
void SetText(string n,string v){texts[n]=v;}
void ChartRedraw(){}
void PanelVisibility(){}
std::map<string,double> saved;void StateSave(string k,double v){saved[k]=v;}
'''
tests=r'''
int main(){
 texts["risk"]="72.50";texts["target"]="145.00";texts["stop"]="1.12345";texts["entry"]="1.13000";
 props["buy"][OBJPROP_TYPE]=OBJ_BUTTON;props["close"][OBJPROP_TYPE]=OBJ_BUTTON;
 props["buy"][OBJPROP_STATE]=1;props["close"][OBJPROP_STATE]=1;
 props["chart_pos_7_sl_line"][OBJPROP_TIMEFRAMES]=99;auto before=texts;
 TogglePanel();assert(panel_collapsed);assert(saved["collapsed"]==1);assert(armed.empty()&&armed_until==0);
 assert(props["background"][OBJPROP_YSIZE]==38);
 assert(props["risk"][OBJPROP_TIMEFRAMES]==0&&props["buy"][OBJPROP_TIMEFRAMES]==0);
 assert(props["headerpnl"][OBJPROP_TIMEFRAMES]==99&&props["collapse"][OBJPROP_TIMEFRAMES]==99);
 assert(!props["buy"][OBJPROP_STATE]&&!props["close"][OBJPROP_STATE]);
 assert(props["chart_pos_7_sl_line"][OBJPROP_TIMEFRAMES]==99);
 TogglePanel();assert(!panel_collapsed&&saved["collapsed"]==0&&props["background"][OBJPROP_YSIZE]==PANEL_H);
 for(auto key:{"risk","target","stop","entry"})assert(texts[key]==before[key]);
 assert(props["risk"][OBJPROP_TIMEFRAMES]==99);
 std::cout<<"Painel extraido: recolher/expandir preserva campos e linhas, desarma confirmacao e limpa botoes.\n";
}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'t.cpp').write_text(shim+f+tests)
 subprocess.run(['g++','-std=c++17',str(p/'t.cpp'),'-o',str(p/'t')],check=True)
 subprocess.run([str(p/'t')],check=True)
print('APIs simuladas; compilacao e verificacao visual no MT5 ainda necessarias.')

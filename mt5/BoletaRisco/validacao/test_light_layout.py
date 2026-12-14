"""Extrai helpers reais de UI e testa recriacao/abas com APIs simuladas."""
from pathlib import Path
import re, subprocess, tempfile
r=Path(__file__).resolve().parents[1];s=(r/'BoletaRisco.mq5').read_text()
def fun(name,ret):
 a=s.index(ret+' '+name+'(');b=s.index('{',a)+1;depth=1
 while depth:
  if s[b]=='{':depth+=1
  elif s[b]=='}':depth-=1
  b+=1
 return s[a:b]
colors=s[s.index('const color UI_BG'):s.index('color PanelInk(')]
def cpp(code):
 return re.sub(r"C'(\d+),(\d+),(\d+)'",lambda m:str(int(m[1])+(int(m[2])<<8)+(int(m[3])<<16)),code)
helpers='\n'.join(fun(n,t) for n,t in [('PanelInk','color'),('PanelRegister','void'),('Label','void'),('Button','void'),('Edit','void'),('Box','void'),('SetText','void'),('PanelVisibility','void'),('TogglePanel','void')])
props=sorted(set(re.findall(r'\b(?:OBJPROP_\w+|CORNER_LEFT_UPPER|OBJ_LABEL|OBJ_BUTTON|OBJ_EDIT|OBJ_RECTANGLE_LABEL|BORDER_FLAT|OBJ_ALL_PERIODS|OBJ_NO_PERIODS)\b',helpers)))
# OBJ_NO_PERIODS must be zero; other values only identify properties/types.
constants='\n'.join(f'const int {n}={0 if n=="OBJ_NO_PERIODS" else i+1};' for i,n in enumerate(props))
shim=r'''
#include <string>
#include <vector>
#include <map>
#include <cassert>
#include <iostream>
using string=std::string;using color=int;using ENUM_OBJECT=int;
const color clrLightSkyBlue=1001,clrGold=1002,clrLightGreen=1003,clrSalmon=1004,clrLightGray=1005,clrWhite=16777215,clrSeaGreen=1006,clrFireBrick=1007,clrDarkSlateGray=1008,clrSteelBlue=1009;
const int COPY_FOLLOWER=2;int InpCopyRole=0;
const int PANEL_H=469;bool panel_copy_tab=false,panel_rules_tab=false,panel_collapsed=false;string armed="close";unsigned long armed_until=100;
std::vector<string> panel_keys;
void StateSave(string,double){}
struct Obj{std::map<int,long> ints;std::map<int,string> texts;};std::map<string,Obj> objects;
string Name(string s){return s;}
int ArraySize(std::vector<string>& v){return v.size();}
void ArrayResize(std::vector<string>& v,int n){v.resize(n);}
int StringFind(string s,string sub){auto pos=s.find(sub);return pos==string::npos?-1:pos;}
bool ObjectCreate(int,string n,int type,int,int,int){if(objects.count(n))return false;objects[n].ints[__TYPE__]=type;return true;}
void ObjectSetInteger(int,string n,int prop,long value){objects[n].ints[prop]=value;}
long ObjectGetInteger(int,string n,int prop){return objects[n].ints[prop];}
void ObjectSetString(int,string n,int prop,string value){objects[n].texts[prop]=value;}
void ChartRedraw(){}
'''.replace('__TYPE__','OBJPROP_TYPE')
tests=r'''
void draw(){Label("title","BOLETA",24,31,clrLightSkyBlue,10);Label("account","Conta",24,134,clrLightGray,8);Edit("risk","75.00",166,24,142);Button("buy","COMPRAR MKT",24,320,142,clrSeaGreen,32);Button("tab_operate","OPERAR",24,56,94,clrDarkSlateGray);Button("tab_rules","REGRAS",123,56,94,clrSteelBlue);Button("tab_copy","COPIADOR",222,56,94,clrSteelBlue);Box("strip_bg",24,86,292,38);Label("strip_day","Dia: +1.00",32,91,clrLightGray,8);Label("rule_daily","Trava",24,152,clrLightGray,8);Label("copy_role","LIDER",24,136,clrLightSkyBlue,11);Button("collapse","-",300,27,24,clrDarkSlateGray);}
int main(){
 for(int i=0;i<50;i++){draw();PanelVisibility();assert(objects["account"].ints[OBJPROP_YDISTANCE]==134);assert(panel_keys.size()==12);}
 assert(objects["risk"].ints[OBJPROP_BGCOLOR]==clrWhite);assert(objects["risk"].ints[OBJPROP_COLOR]==UI_INK);assert(objects["buy"].ints[OBJPROP_BGCOLOR]==UI_BUY);
 assert(objects["tab_operate"].ints[OBJPROP_BGCOLOR]==UI_ACCENT);assert(objects["tab_copy"].ints[OBJPROP_BGCOLOR]==UI_NEUTRAL);assert(objects["tab_rules"].ints[OBJPROP_BGCOLOR]==UI_NEUTRAL);
 assert(objects["buy"].ints[OBJPROP_YSIZE]==32&&objects["risk"].ints[OBJPROP_YSIZE]==24); // altura opcional so nos botoes grandes
 assert(objects["strip_bg"].ints[OBJPROP_BGCOLOR]==UI_STRIP&&objects["strip_day"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS);
 assert(objects["rule_daily"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS); // regras ocultas na aba OPERAR
 panel_rules_tab=true;PanelVisibility();assert(objects["tab_rules"].ints[OBJPROP_BGCOLOR]==UI_ACCENT&&objects["tab_operate"].ints[OBJPROP_BGCOLOR]==UI_NEUTRAL);assert(objects["rule_daily"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS);assert(objects["account"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS&&objects["copy_role"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS);assert(objects["strip_day"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS&&objects["strip_bg"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS);
 panel_rules_tab=false;PanelVisibility();
 assert(objects["account"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS);assert(objects["copy_role"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS);
 panel_copy_tab=true;PanelVisibility();assert(objects["tab_copy"].ints[OBJPROP_BGCOLOR]==UI_ACCENT);assert(objects["account"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS);assert(objects["copy_role"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS);assert(objects["strip_day"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS&&objects["rule_daily"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS);
 TogglePanel();assert(objects["background"].ints[OBJPROP_YSIZE]==38);assert(objects["tab_copy"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS&&objects["tab_rules"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS&&objects["strip_day"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS&&objects["strip_bg"].ints[OBJPROP_TIMEFRAMES]==OBJ_NO_PERIODS);assert(objects["title"].ints[OBJPROP_TIMEFRAMES]==OBJ_ALL_PERIODS);
 TogglePanel();assert(objects["background"].ints[OBJPROP_YSIZE]==PANEL_H);assert(objects["risk"].texts[OBJPROP_TEXT]=="75.00");
 std::cout<<"UI extraida: 50 recriacoes sem acumulo, cadastro unico, tema claro, abas, recolher e campos preservados OK.\n";
}
'''
code=shim
# Property constants must precede functions in the shim.
a=code.index('bool ObjectCreate(');code=code[:a]+constants+'\n'+code[a:]
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'t.cpp').write_text(cpp(code+colors+helpers+tests))
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'t.cpp'),'-o',str(p/'t')],check=True)
 subprocess.run([str(p/'t')],check=True)
# All coordinates in OnInit are absolute; no relative Y move can run once per duplicate.
init=s[s.index('int OnInit()'):s.index('void OnDeinit(')]
assert 'ArrayResize(panel_keys,0)' in init
assert 'ObjectGetInteger(0,name,OBJPROP_YDISTANCE)+30' not in init
# Readability of text on chosen palette (WCAG luminance contrast, small labels >=4.5:1).
values={n:tuple(map(int,(red,green,blue))) for n,red,green,blue in re.findall(r"const color (UI_\w+)=C'(\d+),(\d+),(\d+)'",colors)}
def lum(rgb):
 vals=[v/255 for v in rgb];v=[x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in vals];return sum(a*b for a,b in zip(v,(.2126,.7152,.0722)))
def contrast(a,b):
 lo,hi=sorted((lum(a),lum(b)));return (hi+.05)/(lo+.05)
for ink in ['UI_INK','UI_MUTED','UI_ACCENT','UI_ERROR','UI_WARNING','UI_PROFIT']:assert contrast(values[ink],values['UI_BG'])>=4.5,ink
for bg in ['UI_BUY','UI_SELL','UI_ACCENT']:assert contrast((255,255,255),values[bg])>=4.5,bg
print('Coordenadas absolutas e contraste dos textos verificados; compilacao MetaEditor ainda necessaria.')

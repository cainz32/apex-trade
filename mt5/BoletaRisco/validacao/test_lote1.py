import re, subprocess, tempfile
from pathlib import Path
s = Path(__file__).resolve().parents[1].joinpath('BoletaRisco.mq5').read_text(encoding='utf-8')

def fun(name, ret):
    a = s.index(ret + ' ' + name + '('); b = s.index('{', a) + 1; depth = 1
    while depth:
        if s[b] == '{': depth += 1
        elif s[b] == '}': depth -= 1
        b += 1
    return s[a:b]

shim = r'''
#include <cmath>
#include <cassert>
#include <iostream>
double MathFloor(double x){return std::floor(x);}
double NormalizeDouble(double v,int d){double m=std::pow(10.0,d);return std::round(v*m)/m;}
'''
funcs = '\n'.join(fun(n, t) for n, t in [
    ('RiskBudget', 'double'), ('PartialVolume', 'double'),
    ('AutoBEReached', 'bool'), ('NextStopStreak', 'int')])
tests = r'''
bool eq(double a,double b){return std::fabs(a-b)<1e-9;}
int main(){
 // Risco em % do saldo
 assert(eq(RiskBudget(50,false,1000),50));
 assert(eq(RiskBudget(1,true,10000),100));
 assert(eq(RiskBudget(0.5,true,2500),12.5));
 // Parcial: arredonda para baixo, nunca deixa menos que o minimo e nunca fecha tudo
 assert(eq(PartialVolume(0.10,50,0.01,0.01),0.05));
 assert(eq(PartialVolume(0.01,50,0.01,0.01),0));      // metade seria 0.005
 assert(eq(PartialVolume(0.02,50,0.01,0.01),0.01));
 assert(eq(PartialVolume(0.03,50,0.01,0.01),0.01));   // 0.015 -> 0.01
 assert(eq(PartialVolume(1.0,50,0.1,0.1),0.5));
 assert(eq(PartialVolume(0.05,90,0.01,0.01),0.04));   // sobra 0.01 (>= minimo)
 assert(eq(PartialVolume(0.10,50,0.01,0.05),0.05));   // exatamente no minimo
 assert(eq(PartialVolume(0.09,50,0.01,0.05),0));      // 0.04 < minimo
 assert(eq(PartialVolume(0.06,90,0.01,0.05),0));      // sobraria 0.01 < minimo
 assert(eq(PartialVolume(0.10,50,0,0.01),0));         // passo invalido
 // BE automatico em 1R
 assert(AutoBEReached(true,100,99,101,101.1,1));      // compra: ganho 1 = risco 1
 assert(!AutoBEReached(true,100,99,100.99,101,1));
 assert(AutoBEReached(false,100,101,98.9,99,1));      // venda: ganho 1 (ask)
 assert(!AutoBEReached(false,100,101,98,99.01,1));
 assert(!AutoBEReached(true,100,100,105,105.1,1));    // stop ja na entrada
 assert(!AutoBEReached(true,100,100.5,105,105.1,1));  // stop ja no lucro
 assert(!AutoBEReached(true,100,0,105,105.1,1));      // sem stop
 assert(!AutoBEReached(true,100,99,105,105.1,0));     // recurso desligado
 assert(!AutoBEReached(true,100,99,101.4,101.5,1.5));
 assert(AutoBEReached(true,100,99,101.5,101.6,1.5));
 // Sequencia de stops
 assert(NextStopStreak(0,true,-5)==1);
 assert(NextStopStreak(1,true,-5)==2);
 assert(NextStopStreak(2,false,-5)==2);               // saida manual no prejuizo nao conta
 assert(NextStopStreak(2,true,5)==0);                 // lucro zera
 assert(NextStopStreak(2,false,5)==0);
 assert(NextStopStreak(1,true,0)==1);                 // BE nao altera
 std::cout<<"Lote 1 extraido: risco em %, parcial, BE automatico e sequencia de stops OK.\n";}
'''
with tempfile.TemporaryDirectory() as td:
    p = Path(td); (p/'t.cpp').write_text(shim + funcs + tests)
    subprocess.run(['g++', '-std=c++17', '-Wall', '-Wextra', str(p/'t.cpp'), '-o', str(p/'t')], check=True)
    subprocess.run([str(p/'t')], check=True)

# ---- Lote 2: horario de fechamento e janela de noticias ----
shim2 = r'''
#include <cmath>
#include <cassert>
#include <iostream>
#include <string>
using string=std::string;using ushort=unsigned short;using datetime=long;
double MathAbs(double x){return std::fabs(x);}
int StringFind(string s,string f){auto p=s.find(f);return p==string::npos?-1:(int)p;}
int StringLen(string s){return (int)s.size();}
string StringSubstr(string s,int a,int n=-1){return n<0?s.substr(a):s.substr(a,n);}
ushort StringGetCharacter(string s,int i){return (ushort)s[i];}
long StringToInteger(string s){return std::stol(s);}
void StringTrimLeft(string&s){size_t i=0;while(i<s.size()&&s[i]==' ')i++;s=s.substr(i);}
void StringTrimRight(string&s){while(!s.empty()&&s.back()==' ')s.pop_back();}
'''
funcs2 = '\n'.join(fun(n, t) for n, t in [
    ('ParseClockTime', 'bool'), ('AfterCloseTime', 'bool'), ('InNewsWindow', 'bool')])
tests2 = r'''
int main(){
 int m=-1;
 assert(ParseClockTime("17:50",m)&&m==1070);
 assert(ParseClockTime("7:05",m)&&m==425);
 assert(ParseClockTime("00:00",m)&&m==0);
 assert(ParseClockTime("23:59",m)&&m==1439);
 assert(ParseClockTime(" 09:30 ",m)&&m==570);          // espacos nas pontas
 m=-7;
 assert(!ParseClockTime("24:00",m));assert(!ParseClockTime("12:60",m));
 assert(!ParseClockTime("1750",m));assert(!ParseClockTime("17:5",m));
 assert(!ParseClockTime("9:3",m));assert(!ParseClockTime("ab:cd",m));
 assert(!ParseClockTime("",m));assert(!ParseClockTime(":30",m));assert(!ParseClockTime("123:00",m));
 assert(!ParseClockTime("17:50:00",m));assert(!ParseClockTime("-1:30",m));
 assert(m==-7);                                         // entrada invalida nunca altera o valor
 assert(!AfterCloseTime(1069,1070));assert(AfterCloseTime(1070,1070));assert(AfterCloseTime(1439,1070));
 assert(!AfterCloseTime(0,-1));assert(!AfterCloseTime(1439,-1)); // desligado
 assert(InNewsWindow(1000,1000+600,10));assert(!InNewsWindow(1000,1000+601,10));
 assert(InNewsWindow(1000,1000-600,10));assert(!InNewsWindow(1000,1000-601,10));
 assert(InNewsWindow(1000,1000,10));assert(!InNewsWindow(1000,1000,0)); // minutos=0: desligado
 std::cout<<"Lote 2 extraido: horario HH:MM, janela de fechamento e janela de noticias OK.\n";}
'''
with tempfile.TemporaryDirectory() as td:
    p = Path(td); (p/'t2.cpp').write_text(shim2 + funcs2 + tests2)
    subprocess.run(['g++', '-std=c++17', '-Wall', '-Wextra', str(p/'t2.cpp'), '-o', str(p/'t2')], check=True)
    subprocess.run([str(p/'t2')], check=True)

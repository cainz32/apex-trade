"""2.15: quando a seguidora abre a copia (stop, lado do stop e tolerancia de preco por ativo)."""
import subprocess, tempfile
from pathlib import Path
s = Path(__file__).resolve().parents[1].joinpath('CopyLocal.mqh').read_text(encoding='utf-8')

def fun(name, ret):
    a = s.index(ret + ' ' + name + '('); b = s.index('{', a) + 1; depth = 1
    while depth:
        if s[b] == '{': depth += 1
        elif s[b] == '}': depth -= 1
        b += 1
    return s[a:b]

code = r'''
#include <cmath>
#include <cassert>
#include <string>
#include <iostream>
#include <sstream>
#include <iomanip>
typedef std::string string;
double MathMax(double a,double b){return std::fmax(a,b);} double MathAbs(double a){return std::fabs(a);}
string DoubleToString(double v,int d){std::ostringstream o;o<<std::fixed<<std::setprecision(d)<<v;return o.str();}
''' + fun('CopyEntryProblem', 'string') + r'''
bool has(const string& s,const char* w){return s.find(w)!=string::npos;}
int main(){
 // Nasdaq com 2 casas (Goat 25540.02, stop 25485): seguidora com preco 4-10 pontos diferente agora entra.
 assert(CopyEntryProblem(true,true,25544.20,25540.02,25485,0.01,100,25)=="");
 assert(CopyEntryProblem(true,true,25550.00,25540.02,25485,0.01,100,25)=="");
 // 2.14 recusava (100 pontos = 1 ponto do indice): o limite antigo sozinho nao passa.
 assert(has(CopyEntryProblem(true,true,25544.20,25540.02,25485,0.01,100,0),"preco andou"));
 // Mas nao persegue preco: 20 pontos de indice com stop a 55 passa do limite (25% = 13,75).
 assert(has(CopyEntryProblem(true,true,25560.10,25540.02,25485,0.01,100,25),"preco andou 2008 pontos desde a entrada da lider (limite 1376)"));
 // EURUSD (5 casas), stop de 15 pips: continua valendo 10 pips (100 pontos) — 25% seria so 3,75.
 assert(CopyEntryProblem(false,true,1.09650,1.09608,1.09758,0.00001,100,25)=="");
 assert(has(CopyEntryProblem(false,true,1.09740,1.09608,1.09758,0.00001,100,25),"preco andou 132"));
 // Sem stop e stop do outro lado: motivos claros.
 assert(has(CopyEntryProblem(true,true,25540,25540,0,0.01,100,25),"sem stop"));
 assert(has(CopyEntryProblem(true,true,25480,25540,25485,0.01,100,25),"outro lado"));
 // Pendente: so confere o stop.
 assert(CopyEntryProblem(true,false,25500,25500,25450,0.01,100,25)=="");
 std::cout<<"Entrada da copia: stop, lado e tolerancia por ativo (indice x moeda) OK."<<std::endl;
}
'''
with tempfile.TemporaryDirectory() as d:
    src = Path(d) / 'test.cpp'; src.write_text(code)
    subprocess.run(['g++', '-std=c++17', '-Wall', '-Wextra', str(src), '-o', str(Path(d) / 'test')], check=True)
    print(subprocess.run([str(Path(d) / 'test')], check=True, capture_output=True, text=True).stdout.strip())

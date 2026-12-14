"""Ponte Apex (ApexBridge.mqh) extraida do MQL5 e compilada em C++ com APIs simuladas.
Requer g++. NAO e compilacao do EA nem teste contra MetaTrader/corretora: confere a logica
de aceitar/recusar pedidos (conta, ativo, idade, id repetido, DEMO, campos) e que cada pedido
chama a mesma funcao do botao do painel uma unica vez.
"""
from pathlib import Path
import re, subprocess, tempfile

root = Path(__file__).resolve().parents[1]
s = (root / 'ApexBridge.mqh').read_text()


def extract(name, returns):
    a = s.index(returns + ' ' + name + '(')
    while s.index(')', a) < len(s) and s[s.index(')', a) + 1] == ';':  # pula prototipos
        a = s.index(returns + ' ' + name + '(', a + 1)
    b = s.index('{', a) + 1
    d = 1
    while d:
        if s[b] == '{':
            d += 1
        elif s[b] == '}':
            d -= 1
        b += 1
    return s[a:b]


def to_cpp(code):
    code = re.sub(r'string &(\w+)\[\]', r'std::vector<string>& \1', code)
    code = code.replace('string keys[],values[];', 'std::vector<string> keys,values;')
    code = code.replace('string items[];', 'std::vector<string> items;')
    code = code.replace('(string)', 'ToS()+')  # cast do MQL5 para texto
    return code


shim = r'''
#include <string>
#include <vector>
#include <map>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdarg>
#include <iostream>
using string=std::string; using ushort=unsigned short; using ulong=unsigned long; using uint=unsigned int;
using datetime=long;
struct ToS{}; string operator+(ToS,long v){return std::to_string(v);}
const int INVALID_HANDLE=-1,FILE_READ=1,FILE_WRITE=2,FILE_TXT=4,FILE_ANSI=8,FILE_COMMON=16,FILE_REWRITE=32,FILE_BIN=64;
enum ENUM_ORDER_TYPE{ORDER_TYPE_BUY,ORDER_TYPE_SELL,ORDER_TYPE_BUY_LIMIT,ORDER_TYPE_SELL_LIMIT,ORDER_TYPE_BUY_STOP,ORDER_TYPE_SELL_STOP};
enum ENUM_ACCOUNT_TRADE_MODE{ACCOUNT_TRADE_MODE_DEMO,ACCOUNT_TRADE_MODE_CONTEST,ACCOUNT_TRADE_MODE_REAL};
enum{ACCOUNT_LOGIN,ACCOUNT_TRADE_MODE};
enum ENUM_COPY_ROLE{COPY_OFF,COPY_LEADER,COPY_FOLLOWER};
struct QuotePlan{double volume,entry,sl,tp,loss;};
// entradas e estado do EA
bool InpApexBridge=true,InpApexDemoOnly=true; string InpApexAllowedLogins=""; int InpApexMaxAgeSeconds=10;
ENUM_COPY_ROLE InpCopyRole=COPY_OFF;
string _Symbol="EURUSD"; int _Digits=5;
long login=123456; int trade_mode=ACCOUNT_TRADE_MODE_DEMO; long now_gmt=1000000;
bool busy=false,risk_percent=false,trade_ready=true; string armed="";
string apex_status=""; bool apex_status_error=false; ulong apex_ticket=0; QuotePlan apex_plan; bool apex_plan_valid=false; double apex_fixed_lot=0; bool apex_no_tp=false; int calendar_ticks=0; void ApexCalendarTick(){calendar_ticks++;}
const string APEX_DIR="ApexBridge"; const int APEX_STATE_MS=500;
bool apex_ready=true; string apex_tag="123456_EURUSD"; string apex_last_id=""; string apex_problem=""; ulong apex_state_tick=0;
// registros
std::map<string,string> fields; std::vector<ENUM_ORDER_TYPE> entries; std::vector<string> bulk;
struct Ack{string id;bool ok;string message;string action;}; std::vector<Ack> acks;
bool entry_ok=true;
// arquivos simulados
std::map<string,string> fs; std::vector<string> rd_lines; size_t rd_pos=0;
long AccountInfoInteger(int what){return what==ACCOUNT_LOGIN?login:trade_mode;}
datetime TimeGMT(){return now_gmt;}
ulong GetTickCount64(){return 0;}
int StringLen(const string& x){return (int)x.size();}
ushort StringGetCharacter(const string& x,int i){return (ushort)(unsigned char)x[i];}
string ShortToString(ushort c){return string(1,(char)c);}
void StringTrimLeft(string& x){x.erase(0,x.find_first_not_of(" \t"));}
void StringTrimRight(string& x){size_t p=x.find_last_not_of(" \t\r\n");x=p==string::npos?"":x.substr(0,p+1);}
int StringReplace(string& x,const string& a,const string& b){int n=0;size_t p=0;while((p=x.find(a,p))!=string::npos){x.replace(p,a.size(),b);p+=b.size();n++;}return n;}
double StringToDouble(const string& x){return std::stod(x);}
bool MathIsValidNumber(double v){return std::isfinite(v);}
int StringFind(const string& x,const string& a){size_t p=x.find(a);return p==string::npos?-1:(int)p;}
string StringSubstr(const string& x,int a,int n=-1){return n<0?x.substr(a):x.substr(a,n);}
int StringSplit(const string& x,ushort sep,std::vector<string>& out){out.clear();string cur;for(char c:x){if(c==(char)sep){out.push_back(cur);cur="";}else cur+=c;}out.push_back(cur);return (int)out.size();}
template<class T> int ArraySize(std::vector<T>& a){return (int)a.size();}
template<class T> void ArrayResize(std::vector<T>& a,int n){a.resize(n);}
string StringFormat(const char* f,...){char b[512];va_list v;va_start(v,f);vsnprintf(b,sizeof b,f,v);va_end(v);return b;}
string DoubleToString(double v,int d){return StringFormat("%.*f",d,v);}
void Print(...){} void PrintFormat(...){}
void SetText(string k,string v){fields[k]=v;}
void SyncStopLine(){} void StateSave(string,double){} void Refresh(){}
double TickRound(double p){return p;}
bool FileIsExist(string n,int){return fs.count(n)>0;}
bool FileMove(string a,int,string b,int){if(!fs.count(a))return false;fs[b]=fs[a];fs.erase(a);return true;}
bool FileDelete(string n,int){return fs.erase(n)>0;}
int FileOpen(string n,int){if(!fs.count(n))return INVALID_HANDLE;rd_lines.clear();rd_pos=0;string cur;for(char c:fs[n]){if(c=='\n'){rd_lines.push_back(cur);cur="";}else cur+=c;}if(!cur.empty())rd_lines.push_back(cur);return 1;}
bool FileIsEnding(int){return rd_pos>=rd_lines.size();}
string FileReadString(int){return rd_lines[rd_pos++];}
void FileClose(int){}
void Status(string v,bool e=false){apex_status=v;apex_status_error=e;}
bool TradingReady(){if(!trade_ready){Status("Algo Trading desligado neste MT5.",true);return false;}return true;}
void SendEntry(ENUM_ORDER_TYPE t){entries.push_back(t);if(entry_ok){apex_plan_valid=true;apex_ticket=777;Status("10009: done | lote 0.42");}else Status("Trava diaria ativa.",true);}
void ClosePositions(){bulk.push_back("CLOSE");Status("Fechamentos aceitos: 1 | falhas: 0.");}
void CancelOrders(){bulk.push_back("CANCEL");Status("Pendentes canceladas: 0 | falhas: 0");}
void BreakEven(){bulk.push_back("BE");Status("BE: 1");}
void ClosePartial(){bulk.push_back("PARTIAL");Status("Parcial");}
void ApexAck(string id,bool ok,string message,string action){acks.push_back({id,ok,message,action});}
enum ENUM_ORDER_TYPE_TIME{ORDER_TIME_GTC};
enum{POSITION_SYMBOL,POSITION_SL,POSITION_TP,ORDER_SYMBOL,ORDER_PRICE_OPEN,ORDER_SL,ORDER_TP,ORDER_TYPE_TIME,ORDER_TIME_EXPIRATION};
uint InpDeviationPoints=10;
std::map<ulong,string> pos_symbol, ord_symbol; std::vector<string> trade_calls; bool trade_accept=true;
double mod_sl=-1,mod_tp=-1,mod_price=-1;
struct Trade{
 void SetTypeFillingBySymbol(string){}
 bool PositionClose(ulong t,uint){trade_calls.push_back("close "+std::to_string(t));return trade_accept;}
 bool PositionModify(ulong t,double sl,double tp){trade_calls.push_back("modify "+std::to_string(t));mod_sl=sl;mod_tp=tp;return trade_accept;}
 bool OrderDelete(ulong t){trade_calls.push_back("delete "+std::to_string(t));return trade_accept;}
 bool OrderModify(ulong t,double p,double sl,double tp,ENUM_ORDER_TYPE_TIME,datetime){trade_calls.push_back("omodify "+std::to_string(t));mod_price=p;mod_sl=sl;mod_tp=tp;return trade_accept;}
 uint ResultRetcode(){return 10006;} string ResultRetcodeDescription(){return "rejected";}
} trade;
bool TradeResultOK(bool called){return called;}
ulong selected_ticket=0;
bool PositionSelectByTicket(ulong t){selected_ticket=t;return pos_symbol.count(t)>0;}
bool OrderSelect(ulong t){selected_ticket=t;return ord_symbol.count(t)>0;}
string PositionGetString(int){return pos_symbol[selected_ticket];}
string OrderGetString(int){return ord_symbol[selected_ticket];}
double PositionGetDouble(int k){return k==POSITION_SL?1.07:1.09;}
double OrderGetDouble(int k){return k==ORDER_PRICE_OPEN?1.08:(k==ORDER_SL?1.07:1.09);}
long OrderGetInteger(int){return 0;}
void ApexPublishState(){}
'''

names = [('ApexSafe', 'string'), ('ApexFile', 'string'), ('ApexLoginListed', 'bool'),
         ('ApexTradeModeText', 'string'), ('ApexGateReason', 'string'), ('ApexNum', 'bool'),
         ('ApexIdOK', 'bool'), ('ApexGet', 'string'), ('ApexApplyFields', 'bool'),
         ('ApexTicketAction', 'void'), ('ApexExecute', 'void'), ('ApexPoll', 'void')]
body = '\n'.join(to_cpp(extract(n, r)) for n, r in names)

tests = r'''
string cmd(string id,string action,string extra,long created=-1,string sym="EURUSD",long lg=123456){
 if(created<0)created=now_gmt;
 return "v=1\nid="+id+"\nlogin="+std::to_string(lg)+"\nsymbol="+sym+"\ncreated="+std::to_string(created)+"\naction="+action+"\n"+extra;
}
const string F="risk=50\nrisk_unit=USD\ntarget=100\nstop=1.08420\nentry=\n";
void put(string text){fs["ApexBridge\\cmd_123456_EURUSD.txt"]=text;}
void reset(){fs.clear();entries.clear();bulk.clear();acks.clear();fields.clear();apex_last_id="";InpApexBridge=InpApexDemoOnly=true;trade_calls.clear();trade_accept=true;mod_sl=mod_tp=mod_price=-1;pos_symbol={{11,"EURUSD"},{12,"GBPUSD"}};ord_symbol={{21,"EURUSD"}};
 InpApexAllowedLogins="";trade_mode=ACCOUNT_TRADE_MODE_DEMO;InpCopyRole=COPY_OFF;risk_percent=false;entry_ok=true;trade_ready=true;apex_problem="";}
int main(){
 reset();put(cmd("id-00000001","ENTRY","order_type=BUY\n"+F));ApexPoll();
 assert(entries.size()==1&&entries[0]==ORDER_TYPE_BUY&&acks.size()==1&&acks[0].ok);
 assert(fields["risk"]=="50.00"&&fields["target"]=="100.00"&&fields["stop"]=="1.08420");
 assert(fs.empty()); // pedido reservado e apagado
 ApexPoll();assert(entries.size()==1); // sem arquivo: nada
 put(cmd("id-00000001","ENTRY","order_type=BUY\n"+F));ApexPoll();assert(entries.size()==1&&acks.size()==1); // id repetido
 reset();put(cmd("id-00000002","ENTRY","order_type=SELL\n"+F,now_gmt-11));ApexPoll();
 assert(entries.empty()&&acks.size()==1&&!acks[0].ok); // expirado
 reset();put(cmd("id-00000003","ENTRY","order_type=SELL\n"+F,now_gmt,"GBPUSD"));ApexPoll();assert(entries.empty()&&!acks[0].ok); // outro ativo
 reset();put(cmd("id-00000004","ENTRY","order_type=SELL\n"+F,now_gmt,"EURUSD",999));ApexPoll();assert(entries.empty()&&!acks[0].ok); // outra conta
 reset();trade_mode=ACCOUNT_TRADE_MODE_REAL;put(cmd("id-00000005","ENTRY","order_type=BUY\n"+F));ApexPoll();
 assert(entries.empty()&&!acks[0].ok&&acks[0].message.find("DEMO")!=string::npos); // REAL bloqueada
 reset();trade_mode=ACCOUNT_TRADE_MODE_REAL;InpApexAllowedLogins="111, 123456";put(cmd("id-00000006","ENTRY","order_type=BUY\n"+F));ApexPoll();
 assert(entries.size()==1&&acks[0].ok); // login liberado
 reset();InpApexBridge=false;put(cmd("id-00000007","ENTRY","order_type=BUY\n"+F));ApexPoll();assert(entries.empty()&&!acks[0].ok); // ponte desligada
 reset();InpCopyRole=COPY_FOLLOWER;put(cmd("id-00000008","ENTRY","order_type=BUY\n"+F));ApexPoll();assert(entries.empty()&&!acks[0].ok);
 reset();put(cmd("id-00000009","ENTRY","order_type=BUY_LIMIT\n"+F));ApexPoll();assert(entries.empty()&&!acks[0].ok); // pendente sem entrada
 reset();put(cmd("id-00000010","ENTRY","order_type=BUY_LIMIT\nrisk=50\nrisk_unit=USD\ntarget=100\nstop=1.08\nentry=1.0850\n"));ApexPoll();
 assert(entries.size()==1&&entries[0]==ORDER_TYPE_BUY_LIMIT&&fields["entry"]=="1.08500");
 reset();put(cmd("id-00000011","ENTRY","order_type=BUY\nrisk=1e5\nrisk_unit=USD\ntarget=100\nstop=1.08\n"));ApexPoll();assert(entries.empty()&&!acks[0].ok); // numero invalido
 reset();put(cmd("id-00000012","ENTRY","order_type=BUY\nrisk=0.5\nrisk_unit=PCT\ntarget=100\nstop=1.08\n"));ApexPoll();assert(entries.size()==1&&risk_percent);
 reset();put(cmd("id-00000040","ENTRY","order_type=BUY\nrisk=\nrisk_unit=USD\ntarget=\nstop=\nlot=0.1\n"));ApexPoll();
 assert(entries.size()==1&&acks[0].ok&&apex_fixed_lot==0.1&&apex_no_tp&&fields["stop"]==""&&fields["target"]==""); // lote fixo, sem stop/alvo
 reset();apex_fixed_lot=0;apex_no_tp=false;put(cmd("id-00000041","ENTRY","order_type=BUY\nrisk=50\nrisk_unit=USD\ntarget=\nstop=1.08\n"));ApexPoll();
 assert(entries.size()==1&&apex_fixed_lot==0&&apex_no_tp&&fields["target"]==""); // risco sem alvo
 reset();put(cmd("id-00000042","ENTRY","order_type=BUY\nrisk=50\nrisk_unit=USD\ntarget=100\nstop=\n"));ApexPoll();assert(entries.empty()&&!acks[0].ok); // risco sem stop
 reset();put(cmd("id-00000043","ENTRY","order_type=BUY\nrisk_unit=USD\nlot=-1\n"));ApexPoll();assert(entries.empty()&&!acks[0].ok); // lote invalido
 reset();put(cmd("id-00000013","ENTRY","order_type=HACK\n"+F));ApexPoll();assert(entries.empty()&&!acks[0].ok);
 reset();entry_ok=false;put(cmd("id-00000014","ENTRY","order_type=BUY\n"+F));ApexPoll();assert(entries.size()==1&&!acks[0].ok); // EA recusou (trava)
 reset();put(cmd("id-00000015","CLOSE",""));ApexPoll();assert(bulk.size()==1&&bulk[0]=="CLOSE"&&acks[0].ok&&entries.empty());
 reset();trade_ready=false;put(cmd("id-00000016","BE",""));ApexPoll();assert(bulk.empty()&&!acks[0].ok);
 reset();put(cmd("id-00000017","PREVIEW",F));ApexPoll();assert(entries.empty()&&acks[0].ok&&fields["stop"]=="1.08420");
 reset();put(cmd("bad","ENTRY","order_type=BUY\n"+F));ApexPoll();assert(entries.empty()&&acks.empty()&&fs.empty()); // id invalido: descartado
 reset();busy=true;put(cmd("id-00000018","ENTRY","order_type=BUY\n"+F));ApexPoll();assert(entries.empty()&&fs.size()==1);busy=false;ApexPoll();assert(entries.size()==1);
 reset();put("v=2\nid=id-00000019\nlogin=123456\nsymbol=EURUSD\ncreated="+std::to_string(now_gmt)+"\naction=ENTRY\norder_type=BUY\n"+F);ApexPoll();assert(entries.empty()&&!acks[0].ok);
 std::cout<<"ApexBridge extraido: conta, ativo, idade, id repetido, DEMO/lista, seguidor, campos, pendente, recusa da EA e acoes OK.\n";
}
'''

with tempfile.TemporaryDirectory() as td:
    p = Path(td)
    (p / 'test.cpp').write_text(shim + body + tests)
    subprocess.run(['g++', '-std=c++17', '-Wall', '-Wno-unused-parameter', '-Wno-varargs', str(p / 'test.cpp'), '-o', str(p / 'test')], check=True)
    subprocess.run([str(p / 'test')], check=True)

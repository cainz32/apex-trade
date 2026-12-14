"""Testa CopyInit real extraido, com APIs simuladas; nao compila MQL5."""
from pathlib import Path
import subprocess,tempfile,re
s=(Path(__file__).resolve().parents[1]/'CopyLocal.mqh').read_text()
a=s.index('bool CopyInit()');b=s.index('{',a)+1;depth=1
while depth:
 if s[b]=='{':depth+=1
 elif s[b]=='}':depth-=1
 b+=1
body=s[a:b]
# Translate only MQL integer-to-string casts, preserving the actual account checks.
while '(string)' in body:
 a=body.rindex('(string)');start=a+8
 match=re.match(r'\w+',body[start:]);end=start+len(match.group())
 if body[end:end+1]=='(':
  level=1;end+=1
  while level:
   if body[end]=='(':level+=1
   elif body[end]==')':level-=1
   end+=1
 body=body[:a]+'std::to_string('+body[start:end]+')'+body[end:]
shim=r'''
#include <string>
#include <cassert>
#include <iostream>
using string=std::string;using ulong=unsigned long;using ushort=unsigned short;
const int COPY_OFF=0,COPY_LEADER=1,COPY_FOLLOWER=2,MQL_TESTER=1,ACCOUNT_CURRENCY=2,ACCOUNT_MARGIN_MODE=3,ACCOUNT_MARGIN_MODE_RETAIL_HEDGING=2,ACCOUNT_LOGIN=4,ACCOUNT_SERVER=5;
const int FILE_READ=1,FILE_WRITE=2,FILE_BIN=4,FILE_COMMON=8,INVALID_HANDLE=-1;
int InpCopyRole=COPY_LEADER,InpCopyMaxAgeSeconds=10,InpCopyMaxEntryDeviationPoints=100,margin_mode=2;double InpCopyMaxEntryDeviationStopPct=25;
string InpCopyGroup="GRUPO01",InpCopyLeaderServer="SOURCE",currency="USD",server="LOCAL",copy_file,copy_namespace,copy_tag,copy_message,copy_bound_server;
long InpCopyLeaderLogin=1001,login=2001,copy_bound_login=0;
ulong InpCopyMagic=43,InpMagic=42,InpDeviationPoints=10;double InpCopyRiskUSD=25;
int copy_lock=-1,account_mode=2;bool tester=false,file_ok=true;
struct Trade{void SetExpertMagicNumber(ulong){}void SetDeviationInPoints(ulong){}void SetAsyncMode(bool){}}copy_trade;
bool MQLInfoInteger(int){return tester;}
string AccountInfoString(int key){return key==ACCOUNT_CURRENCY?currency:server;}
long AccountInfoInteger(int key){if(key==ACCOUNT_MARGIN_MODE)return margin_mode;if(key==ACCOUNT_LOGIN)return login;return account_mode;}
template<class... T> void Print(T...){}
int StringLen(string s){return s.size();}
ushort StringGetCharacter(string s,int i){return s[i];}
unsigned StableHash(string){return 1234;}
string StringFormat(const char*,unsigned){return "BC000004D2_";}
int FileOpen(string,int){return file_ok?55:-1;}
'''
tests=r'''
void reset(){InpCopyRole=COPY_LEADER;currency="USD";server="LOCAL";login=2001;margin_mode=2;tester=false;file_ok=true;InpCopyGroup="GRUPO01";InpCopyLeaderLogin=1001;InpCopyLeaderServer="SOURCE";InpCopyMagic=43;InpMagic=42;InpCopyRiskUSD=25;}
int main(){
 for(int mode:{0,1,2}){reset();account_mode=mode;assert(CopyInit());assert(copy_bound_login==2001);reset();account_mode=mode;InpCopyRole=COPY_FOLLOWER;assert(CopyInit());}
 reset();currency="EUR";assert(!CopyInit());reset();InpCopyRole=COPY_FOLLOWER;margin_mode=0;assert(!CopyInit());
 reset();tester=true;assert(!CopyInit());reset();file_ok=false;assert(!CopyInit());
 reset();InpCopyRole=COPY_FOLLOWER;InpCopyLeaderLogin=login;InpCopyLeaderServer=server;assert(!CopyInit());
 reset();InpCopyGroup="../invalid";assert(!CopyInit());reset();InpCopyMagic=InpMagic;assert(!CopyInit());reset();InpCopyRiskUSD=0;assert(!CopyInit());
 std::cout<<"CopyInit extraido: modos de conta aceitos, USD/hedging preservados, origem distinta, grupo, magic, risco e lock verificados.\n";
}
'''
with tempfile.TemporaryDirectory() as td:
 p=Path(td);(p/'test.cpp').write_text(shim+body+tests)
 subprocess.run(['g++','-std=c++17','-Wall','-Wextra',str(p/'test.cpp'),'-o',str(p/'test')],check=True)
 subprocess.run([str(p/'test')],check=True)
assert 'ACCOUNT_TRADE_MODE' not in s[s.index('void CopyCycle()'):]
print('Tipo da conta tambem nao bloqueia CopyCycle; identidade e moeda continuam conferidas.')

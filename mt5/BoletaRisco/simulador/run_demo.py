"""Execute: py simulador/run_demo.py. Gera JSON e HTML; nao abre MT5/contas/rede."""
import json
from pathlib import Path
from dataclasses import replace, asdict
from model import Follower, VirtualBroker, Row, Snapshot


def run():
    followers = [Follower(VirtualBroker('Seguidora A', 2001), 50), Follower(VirtualBroker('Seguidora B', 2002), 25)]
    rows = []
    steps = []
    clock = 100000

    def step(title, change=None, duplicate=False):
        nonlocal clock
        clock += 1
        if change:
            change()
        snap = Snapshot('GRUPO01', 'SERVIDOR_VIRTUAL', 1001, clock, True, rows)
        wire = snap.dumps()
        for follower in followers:
            follower.cycle(wire, clock)
            if duplicate:
                follower.cycle(wire, clock)
        steps.append({'titulo': title, 'hora_virtual': clock, 'lider': [asdict(r) for r in rows],
                      'seguidoras': [f.view() for f in followers], 'snapshot': wire})
        print(f'\n{len(steps):02d}. {title}')
        for f in followers:
            print(f'  {f.broker.name}: {len(f.broker.items)} operacao(oes), {f.broker.sent} envio(s), risco US$ {f.risk:.2f}')
            if f.events:
                print('   ', f.events[-1])

    step('Conexao inicial vazia: baseline, sem ordens')
    for f in followers:
        f.paused = False
    step('Lider abre BUY #101; cada seguidora calcula seu lote', lambda: rows.append(Row(101)), duplicate=True)
    assert abs(followers[0].broker.items[101].volume-.1)<1e-8
    assert abs(followers[1].broker.items[101].volume-.05)<1e-8
    assert [f.broker.sent for f in followers] == [1, 1]
    step('Lider move stop para BE e altera alvo', lambda: rows.__setitem__(0, replace(rows[0], sl=1.1, tp=1.112)))
    step('Lider encerra metade; seguidoras reduzem pelo passo de lote', lambda: rows.__setitem__(0, replace(rows[0], volume=.05)))
    step('Lider encerra o restante', rows.clear)
    step('Lider cria BUY LIMIT #102', lambda: rows.append(Row(102, type=2, entry=1.099, sl=1.094, tp=1.109)))
    step('Lider ajusta preco e stop da pendente', lambda: rows.__setitem__(0, replace(rows[0], entry=1.098, sl=1.093)))
    step('Lider cancela a pendente', rows.clear)
    step('Lider cria BUY LIMIT #103', lambda: rows.append(Row(103, type=2, entry=1.099, sl=1.094, tp=1.109)))
    followers[0].broker.fill(103)
    step('Lider e A executam pendente; B ainda nao executou', lambda: rows.__setitem__(0, replace(rows[0], type=0)))
    assert 103 in followers[0].broker.items and 103 not in followers[1].broker.items
    step('Lider encerra #103; nenhuma entrada duplicada', rows.clear)
    followers[0].paused = True
    step('A pausada: nova venda somente em B', lambda: rows.append(Row(104, type=1, sl=1.105, tp=1.09)))
    followers[0].paused = False
    step('A reativada: nao entra atrasada em #104')
    step('Encerramento da venda', rows.clear)
    followers[1].daily_realized = 150
    step('B atinge meta virtual e trava')
    step('Nova compra #105: somente A, B permanece travada', lambda: rows.append(Row(105)))
    assert 105 in followers[0].broker.items and 105 not in followers[1].broker.items
    step('Fim: encerramento das copias', rows.clear)
    assert all(not f.broker.items for f in followers)
    return steps


def report(steps, folder):
    folder.mkdir(parents=True, exist_ok=True)
    (folder/'resultado.json').write_text(json.dumps(steps, ensure_ascii=False, indent=2), encoding='utf-8')
    data = json.dumps(steps, ensure_ascii=False).replace('</', '<\\/')
    html = r'''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Boleta Copy — teste virtual</title>
<style>body{margin:0;background:#101722;color:#e4edf8;font:16px system-ui;padding:24px}main{max-width:1200px;margin:auto}h1{font-size:26px}aside{background:#493919;padding:16px;border-radius:8px}button,select{padding:12px;background:#244e7c;color:white;border:1px solid #5381b0;border-radius:6px;margin:12px 6px 12px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}.card{background:#1a283a;border:1px solid #37506c;border-radius:10px;padding:18px}small{color:#a8bbd0}li{margin:8px 0}table{width:100%;font-size:13px;border-collapse:collapse}td,th{text-align:left;border-bottom:1px solid #37506c;padding:8px 2px}pre{overflow:auto;font-size:12px}.state{color:#ffce64}#title{min-height:60px}footer{margin-top:28px;color:#a8bbd0}</style>
<main><h1>Boleta + Copy • líder e duas seguidoras virtuais</h1><aside><b>SIMULAÇÃO, SEM MT5.</b> Este relatório executa um modelo Python do protocolo e das regras. Não executa o EA MQL5 nem conecta a servidores de negociação. Valores e execuções são virtuais.</aside>
<button id="prev">← Anterior</button><button id="next">Próximo →</button><select id="step"></select><h2 id="title"></h2><div class="grid" id="cards"></div>
<details><summary>Snapshot BRC2 desta etapa</summary><pre id="wire"></pre></details><footer>Aceitação virtual não comprova execução em corretora. Sem spread, comissão, swap, liquidez ou latência real neste modelo. Os limites diários são ilustrativos. A versão EA precisa ser compilada e validada em demo separadamente.</footer></main>
<script>const steps=__DATA__;let index=0;const sel=document.getElementById('step');steps.forEach((s,i)=>{let o=document.createElement('option');o.value=i;o.textContent=`Etapa ${i+1}`;sel.append(o)});const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function table(items){return items.length?'<table><tr><th>ID</th><th>Tipo</th><th>Lote</th><th>SL / TP</th></tr>'+items.map(r=>`<tr><td>${r.id}</td><td>${['BUY','SELL','BUY LIMIT','SELL LIMIT','BUY STOP','SELL STOP'][r.type]}</td><td>${r.volume.toFixed(2)}</td><td>${r.sl.toFixed(5)}<br>${r.tp.toFixed(5)}</td></tr>`).join('')+'</table>':'<p>Sem operações abertas.</p>'}
function draw(){let s=steps[index];sel.value=index;document.getElementById('title').textContent=`${index+1}. ${s.titulo}`;let leader=`<section class="card"><small>LÍDER VIRTUAL</small><h2>Conta 1001</h2><p>Boleta → grupo GRUPO01</p>${table(s.lider)}</section>`;document.getElementById('cards').innerHTML=leader+s.seguidoras.map(f=>`<section class="card"><small>SEGUIDOR VIRTUAL</small><h2>${esc(f.nome)}</h2><p>Risco por operação: US$ ${f.risco.toFixed(2)}</p><p class="state">${f.travada?'TRAVADA':f.pausada?'PAUSADA':'ATIVA'}</p><p>Saldo US$ ${f.saldo.toFixed(2)}<br>Resultado aberto US$ ${f.flutuante.toFixed(2)}<br>Envios virtuais acumulados: ${f.envios}</p>${table(f.operacoes)}<ul>${f.eventos.map(e=>`<li>${esc(e)}</li>`).join('')}</ul></section>`).join('');document.getElementById('wire').textContent=s.snapshot}sel.onchange=()=>{index=Number(sel.value);draw()};document.getElementById('prev').onclick=()=>{index=Math.max(0,index-1);draw()};document.getElementById('next').onclick=()=>{index=Math.min(steps.length-1,index+1);draw()};draw();</script></html>'''
    path = folder/'relatorio.html'
    path.write_text(html.replace('__DATA__', data), encoding='utf-8')
    return path


if __name__ == '__main__':
    print('SIMULACAO PYTHON: 3 contas virtuais. Nenhum terminal MT5 ou envio real.')
    steps = run()
    destination = report(steps, Path(__file__).resolve().parent/'saida')
    print('\nCenarios concluidos. Abra no navegador:', destination)

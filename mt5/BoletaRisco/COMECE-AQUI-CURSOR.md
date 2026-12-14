# Comece aqui: teste virtual, sem compilar e sem outro MT5

Este pacote tem duas partes independentes:

1. **Simulador Python:** uma líder e duas seguidoras virtuais. Roda agora, sem MetaTrader, acesso às contas, corretora, rede ou bibliotecas externas.
2. **EA experimental v2.05:** fonte da boleta com os modos Desligado, Líder e Seguidor. Ele NÃO é executado pelo simulador. Ainda não foi compilado no MetaEditor nem validado entre terminais MT5.

## Passo a passo no Cursor

1. Extraia o ZIP inteiro. Não execute de dentro do ZIP.
2. No Cursor, **File → Open Folder**, escolha a pasta extraída que contém este documento e a pasta `simulador`.
3. Abra **Terminal → New Terminal**.
4. Digite e pressione Enter:

```powershell
py -3 simulador/run_demo.py
```

Se o Windows disser que `py` não foi encontrado, instale Python 3.10 ou superior em https://www.python.org/downloads/windows/ e reabra o Cursor. O simulador não instala pacotes. Se você já usa `python` em vez de `py`, use `python simulador/run_demo.py`.

5. Ao terminar, abra `simulador/saida/relatorio.html` com o navegador. Há botões **Anterior / Próximo** para percorrer 17 etapas e comparar líder, seguidora A e seguidora B.
6. Para executar os 30 testes automáticos do simulador:

```powershell
py -3 -m unittest discover -s simulador -p "test_*.py" -v
```

Você também pode dar dois cliques em `INICIAR-SIMULACAO.cmd`, se o launcher `py` estiver instalado. Ele roda o cenário e abre o relatório local.

## Se preferir pedir à IA do Cursor

Cole no chat do Cursor:

> Execute somente o simulador Python deste pacote. Leia COMECE-AQUI-CURSOR.md. Rode py -3 simulador/run_demo.py e depois py -3 -m unittest discover -s simulador -p "test_*.py" -v. Se não houver Python, me avise. Não compile MQL5, não instale ou abra MT5 e não conecte contas. Não altere os arquivos antes de explicar qualquer erro. Mostre o resultado dos testes e indique o relatório HTML gerado. Identifique tudo como simulação, sem afirmar que o EA ou três terminais MT5 foram executados.

## O que aparece no teste

- Líder virtual 1001, no grupo GRUPO01.
- Seguidora A virtual 2001, risco US$ 50 por operação.
- Seguidora B virtual 2002, risco US$ 25 por operação.
- Com entrada 1,10000 e SL 1,09500 no contrato fictício de EURUSD, os lotes calculados são 0,10 e 0,05.
- Ajuste de SL para BE, mudança de TP, encerramento parcial e total.
- Criação, ajuste e cancelamento de pendentes.
- Quando só a líder executa uma pendente, a seguidora cancela a sua ainda não executada; não persegue o preço com nova entrada a mercado.
- Pausa individual, retorno sem entrada atrasada e trava diária de uma seguidora.
- Repetir o mesmo snapshot não cria ordens duplicadas.

O relatório mostra **execuções virtuais aceitas pelo modelo**, não aceitação de uma corretora. Ele não desenha três janelas reais do MT5. Testar em máquinas virtuais com MT5 real exigiria preparar esse ambiente e contas demo separadamente.

## Critérios para avançar

O cenário deve terminar com as duas seguidoras sem exposição. Os testes devem terminar em `OK`. Isso permite revisar a lógica antes da integração, mas não libera uso do copy em contas reais nem comprova compatibilidade com mesas proprietárias.

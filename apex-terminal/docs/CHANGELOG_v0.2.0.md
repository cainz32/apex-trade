# Apex Terminal v0.2.0

## Execução pela BoletaRisco (principal)
- Nova boleta flutuante em vidro (direção de design B), aberta pelo botão **Boleta** na barra superior.
- A execução passa pela EA **BoletaRisco 2.07** (`mt5/BoletaRisco/ApexBridge.mqh`). O Apex grava um pedido em `Common\Files\ApexBridge`, e a EA executa pelas mesmas funções dos botões do painel. Trava diária, pausa após stops, notícias, spread, limites, margem e lote por risco continuam sendo aplicados pela EA.
- Campos: risco (US$ ou % do saldo), alvo em US$, preço do stop, entrada (limite/stop). Os valores são espelhados no painel da EA (sem enviar ordem) para ela calcular o lote e desenhar o stop no gráfico. O lote calculado pela EA aparece na boleta.
- Ações BE, Parcial, Encerrar e Cancelar, todas com confirmação.
- A boleta mostra o estado da EA: conexão, conta, dia, resultado aberto, posições/pendentes e bloqueios.

## Backend
- `backend/app/bridge.py` e as rotas `/api/bridge/status`, `/api/bridge/entry`, `/api/bridge/preview` e `/api/bridge/action`.
- Aceita contas DEMO, REAL e de mesa (escolha do usuário). Uma trava opcional de DEMO pode ser ligada com `APEX_BRIDGE_DEMO_ONLY=true` e `InpApexDemoOnly=true`. Logins listados continuam liberados com a trava ligada. Em conta que não é DEMO, a confirmação mostra um aviso.
- Pedido sem resposta em 8 s: se a EA ainda não o pegou, ele é retirado (nada é enviado). Se ela pegou, o Apex avisa para conferir o MT5 antes de repetir.
- O envio direto pelo Python (`/api/mt5/order`) continua no código como reserva, desligado (`APEX_ENABLE_DEMO_TRADING=false`). A interface não o usa mais.
- Testes: `python -m unittest discover -s tests -t .` (13 testes, com uma EA simulada).

## Removido
- A antiga aba **Boleta** do painel inferior e o modal de confirmação que enviava volume direto ao MT5.

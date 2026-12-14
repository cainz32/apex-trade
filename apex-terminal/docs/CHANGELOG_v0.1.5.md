# Apex Terminal v0.1.5

## Desenhos
- Refeita a camada de interação: desenhos agora usam uma camada própria de captura de ponteiro acima do canvas do gráfico, sem depender do evento de clique interno do Lightweight Charts.
- Ferramentas: cursor, horizontal, vertical, trendline, ray, rectangle, Fibonacci retracement, brush, long position e short position.
- As marcações continuam ancoradas em preço/tempo e são salvas localmente por gráfico e ativo.
- Menu do gráfico permite desfazer o último desenho e limpar os desenhos do gráfico.

## Negociação MT5 (somente DEMO)
- Nova aba Boleta com conta/servidor atual, ativo, tipo de ordem, volume, entrada, Stop Loss e Take Profit.
- Tipos disponíveis no backend: BUY/SELL a mercado, Buy/Sell Limit e Buy/Sell Stop.
- Toda ordem exige confirmação na interface.
- O backend verifica a conta novamente e rejeita qualquer conta que não seja DEMO.
- A execução fica desligada por padrão. Só pode ser habilitada com `APEX_ENABLE_DEMO_TRADING=true` em `backend/.env` depois de confirmar que o MT5 está logado em conta DEMO.
- Não há troca de conta nem armazenamento de credenciais no Apex: a ordem vai para a conta atualmente aberta no MT5.

## Limites desta versão
- Sem execução em conta real.
- Sem ordens stop-limit, trailing stop, modificação/fechamento de posição pela interface ou bridge de controle individual das EAs.
- A política de volume, tick size, stops level e permissões do símbolo é validada no backend; a corretora/servidor ainda pode rejeitar uma ordem por regras adicionais.

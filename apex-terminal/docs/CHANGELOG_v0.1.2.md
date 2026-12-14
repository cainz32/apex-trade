# Apex Terminal v0.1.2 — correções de interação

## Corrigido
- Ferramentas de desenho agora usam o evento `subscribeClick` do Lightweight Charts, em vez de depender do evento de ponteiro no contêiner externo.
- Linha horizontal: um clique no gráfico cria o nível.
- Linha de tendência e retângulo: dois cliques definem os pontos inicial e final.
- Primeiro ponto fica marcado enquanto a ferramenta aguarda o segundo clique.
- Desenhos continuam salvos localmente por gráfico e ativo.
- Prévia demonstrativa usa candles OHLC determinísticos com variação de corpo e pavio menos regular.
- Gráfico mostra inicialmente cerca de 58 candles com espaçamento maior para melhorar a leitura em layouts com quatro painéis.

## Adicionado
- SMA 20 e SMA 50 com séries reais de média móvel, ativadas no painel inferior `Indicadores`.
- Painéis funcionais de `Conexão` e `Ajuda`.
- Alternância para mostrar/ocultar a watchlist.
- Ordenação alfabética dos ativos na watchlist.
- Popovers de notificação e perfil; preferências com restauração do layout inicial.
- Atalho Ctrl+K para focar a busca de ativos.
- Suporte a até seis gráficos; 5–6 gráficos são organizados em uma grade de três colunas.

## Ainda não faz parte desta versão
- Não há execução de ordens.
- EA Manager ainda é informativo; controle individual de EAs requer ApexBridge MQL5.
- A barra de ferramentas de desenho ainda possui cursor, linha horizontal, tendência e retângulo. Fibonacci e demais ferramentas ficam para etapas posteriores.
- Sem conector MT5 ativo, os candles são dados demonstrativos, não preços reais.

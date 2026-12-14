# Alterações 2.06 (sobre a 2.05)

Mudanças pequenas e conservadoras. Os padrões novos não alteram o comportamento da 2.05.

| # | Mudança | Onde |
|---|---|---|
| 1 | **Comissão no risco** (`InpCommissionPerLotUSD`, padrão 0): o lote passa a respeitar risco = perda no stop + comissão (ida+volta). Ex.: risco US$ 50, SL de 500 pts em EURUSD, comissão US$ 7/lote → 0,09 lote (antes 0,10, que perdia ~US$ 50,70). | `MakePlan`, `CopyOpen` |
| 2 | **Filtro de spread** (`InpMaxSpreadPoints`, padrão 0 = desligado): bloqueia novas entradas da boleta e do copy acima do limite. Não afeta a prévia do gráfico nem saídas. | `SendEntry`, `CopyOpen` |
| 3 | **Backoff de 2 s** em ajustes/saídas rejeitados na seguidora: antes o mesmo SL/TP rejeitado era reenviado a cada 500 ms (pode irritar corretora/mesa). Saídas por ausência na origem não são atrasadas. | `CopySync` |
| 4 | **Fechamento não desiste em silêncio**: se `SetTypeFillingBySymbol` falhava, a trava diária e o copy pulavam o fechamento sem aviso. Agora registram no Diário e tentam fechar mesmo assim. | `DailyFlatten`, `CopyMissingFromSource`, `CopySync` |
| 5 | **Publicação do líder** tenta `FileMove` uma segunda vez após 25 ms, caso a seguidora esteja lendo o arquivo. | `CopyPublish` |

| 6 | **Fundo branco**: faixas de entrada/alvo/stop e linhas passam a usar tons pastel/escuros quando o fundo do gráfico é claro (antes eram blocos escuros fixos que escondiam as velas). Detecta o fundo sozinho e se ajusta se você trocar o tema do gráfico. Fundo preto fica idêntico ao anterior. | `ChartIsLight`, `GraphTrade`, `SyncStopLine` |
| 7 | **Painel recolhido persiste** ao trocar timeframe (que reinicia o EA). A aba OPERAR/COPIADOR escolhida também. Guardado em variável temporária por gráfico: some ao fechar o terminal. | `TogglePanel`, `OnInit` |

Validação: os 9 scripts de `validacao/` e os 30 testes do simulador passam (testes de `test_copy_mql.py` e `test_preview_drag.py` foram atualizados; o backoff tem teste novo). **Continua sem compilação no MetaEditor**: compile com F7 antes de usar.

## Novo layout do painel (2.06)

Painel de 320 x 538 px para 320 x 469 px (cerca de 13% menor). Coordenadas continuam absolutas, sem acumular deslocamento ao reiniciar.

- **Faixa de status** sempre visível (Dia, Aberto, Pos/Pend, Trava), em todas as abas. Substitui as linhas "Em aberto" e "TRAVA DIARIA". O texto completo da trava fica no tooltip e na aba REGRAS.
- **Aba OPERAR** mais enxuta: conta e saldo em uma linha, relação risco/retorno (R/R) na linha do alvo, em amarelo quando R/R < 1. COMPRAR/VENDER maiores (32 px). BE, ENCERRAR e CANCELAR em uma única linha.
- **Nova aba REGRAS** (somente leitura): trava diária, spread, comissão, margem, desvio, BE e escopo, lidos dos parâmetros do EA.
- **Barra recolhida** mostra o resumo: `Dia +x | Aberto +y`.
- Linha "Acoes: ..." (escopo) foi para a aba REGRAS; ainda aparece no tooltip de Pos/Pend.
- Removida a dica "Simulador Python..." da aba COPIADOR.

Ainda NÃO implementados (o layout está pronto para recebê-los): limite de trades, pausa após stop, fechamento parcial, BE automático, risco em %, horário de fechamento, notícias, alertas, atalhos e diário CSV.

## Lote 1 de funções (2.06)

Todos os padrões novos são **0 = desligado**, exceto `InpPauseAfterStops` (1) e `InpPartialClosePercent` (50) e `InpMaxRiskPercent` (5), que só valem quando o recurso correspondente é usado.

| Recurso | Parâmetro | O que faz |
|---|---|---|
| Campos sobrevivem à troca de timeframe | (automático) | Risco, alvo, stop, entrada e o modo US$/% voltam como você deixou. Stop e entrada só voltam se o ativo for o mesmo. Vale só para troca de timeframe/ativo; mudar parâmetros do EA usa os valores novos. |
| Limite de trades por dia | `InpMaxTradesPerDay` | Bloqueia nova entrada pela boleta quando o dia (o mesmo da trava diária) já teve N posições abertas no escopo. |
| Limite de abertas | `InpMaxOpenPositions` | Posições + pendentes do escopo. |
| Pausa após stop | `InpPauseMinutes`, `InpPauseAfterStops` | Após N stops seguidos (perda por SL), bloqueia entradas por X minutos. Lucro zera a sequência; saída manual no prejuízo e BE não contam. Persiste ao reiniciar o terminal. |
| Botão PARC | `InpPartialClosePercent` | Fecha esse % do volume de cada posição do escopo (confirmação com duplo clique). Arredonda para baixo no passo do lote e nunca deixa restar menos que o lote mínimo. |
| BE automático | `InpAutoBEMultipleR` | Ao atingir N vezes o risco inicial, move o stop para a entrada (+ `InpBEOffsetPoints`). Sem reenvio se a corretora recusar (nova tentativa só após 3 s). |
| Risco em % do saldo | `InpRiskPercentMode`, `InpMaxRiskPercent` | Botão US$/% ao lado de "RISCO". Ao alternar, o valor é convertido para manter o mesmo risco. Teto de segurança para evitar digitar 50 em vez de 0,5. |

**Decisão de projeto:** a aba REGRAS continua **somente leitura**. Os limites ficam nos parâmetros do EA de propósito: se pudessem ser afrouxados pelo painel, deixariam de proteger justamente no momento de impulso.

**Limitações conhecidas**
- Limites de trades/abertas e pausa valem para entradas da **boleta (líder ou modo desligado)**. Não bloqueiam as cópias na SEGUIDORA.
- A pausa só conta stops ocorridos enquanto o EA estava rodando.
- O limite de trades conta posições distintas; aumentar uma posição existente em conta netting não conta como novo trade.
- O BE automático e o PARC agem no escopo configurado (`InpScope`).

## Etiquetas do gráfico (2.06)

Problema: as etiquetas PRÉVIA ALVO/ENTRADA/STOP (300 px fixos, coladas na borda direita) cobriam as últimas velas, porque o gráfico não reservava espaço à direita.

- `InpReserveRightMargin` agora vem **ligado** por padrão: a margem direita do gráfico é reservada (340 px) e as etiquetas ficam no espaço livre. O enquadramento original é restaurado ao remover o EA. Para manter o enquadramento sem mexer, desligue o parâmetro (as etiquetas voltam a poder cobrir velas).
- Largura da etiqueta passou a seguir o texto (170 a 300 px), em vez de fixa.
- **Atenção:** o MT5 pode manter os valores antigos dos parâmetros ao reanexar o EA. Se as etiquetas ainda cobrirem velas, abra Parâmetros > Entradas e marque `InpReserveRightMargin = true`.

## Lote 2 de funções (2.06)

Todos desligados por padrão, exceto alertas por janela/som e diário CSV.

| Recurso | Parâmetro | O que faz |
|---|---|---|
| Fechar tudo no horário | `InpCloseAllTime` ("HH:MM", horário do **servidor**) | Da hora configurada até o fim do dia do servidor: cancela pendentes e fecha posições do escopo (nova tentativa a cada 3 s) e bloqueia novas entradas. Alerta no início e se não concluir em 60 s. Também fecha posições abertas por outras fontes dentro do escopo. |
| Filtro de notícias | `InpNewsBlockMinutes`, `InpNewsMinImportance`, `InpNewsCurrencies` | Bloqueia novas entradas N min antes/depois de eventos do calendário do MT5 (impacto alto, ou médio+alto). Moedas: as do ativo, ou a lista informada. Se o calendário estiver indisponível, o filtro fica **inativo** e isso aparece na aba REGRAS. Não funciona no testador. |
| Alertas | `InpAlertPopup`, `InpAlertSound`, `InpAlertPush` | Trava diária ativada, pausa após stop, fechamento por horário (início e falha) e, na seguidora, líder sem sinal válido por mais de 10 s. Mensagem repetida em 60 s é ignorada. Celular exige MetaQuotes ID configurado. |
| Atalhos de teclado | `InpHotkeys` | Shift+B compra e Shift+S vende a mercado, **só com confirmação** (apertar de novo em até 5 s). Desligado nas seguidoras. |
| Diário CSV | `InpJournalCSV` | Arquivo `BoletaRisco_Diario_<conta>.csv` em `Common\Files`. Registra ENTRADA (planejado: risco pedido, lote, preço, SL, TP, risco estimado, margem), ENTRADA_FALHOU, BLOQUEIO (com motivo), FECHAMENTO (resultado líquido e motivo: stop, alvo, manual...), PARCIAL, BE_AUTO, PAUSA, TRAVA_DIARIA e FECHAR_HORARIO. Decimais com vírgula e datas ISO, para abrir direto no Excel em português. Não grava no testador. |

Aba REGRAS reorganizada (linhas mais curtas, seção FERRAMENTAS) para caber os novos itens; continua somente leitura.

**Limitações**
- Notícias e atalhos dependem do ambiente (calendário da corretora; leitura da tecla Shift pelo terminal) e não puderam ser validados aqui; teste em demo.
- O horário de fechamento usa a hora do servidor, não a do seu computador.
- As regras de entrada (horário, notícias, limites, pausa) valem para a boleta, não para as cópias na seguidora.

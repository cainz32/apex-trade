# Boleta de Risco MT5 — v1.61 — valores em USD

Painel compacto de 320 × 488 pixels (17% menos área que a v1.51). Recolhido, ocupa 320 × 38 pixels.

EA manual em MQL5. Risco/stop financeiro e alvo são informados em dólares. Pontos aparecem apenas como referência calculada. Não opera por sinais.

## Instalar

1. No MT5 para computador: Arquivo → Abrir Pasta de Dados.
2. Copie `BoletaRisco.mq5` para `MQL5/Experts/BoletaRisco/`.
3. Abra no MetaEditor e pressione F7 para compilar.
4. Arraste o EA para o gráfico e habilite Algo Trading e a negociação por EA.
5. Teste em demonstração antes de usar na mesa.

O código ainda não foi compilado nem executado em MT5 neste ambiente. A imagem fornecida é uma ilustração, não uma captura do terminal.

## Operar em dólares

- **Risco / stop (USD):** perda teórica máxima desejada por ordem. Exemplo: 50.
- **Alvo de lucro (USD):** lucro bruto desejado por ordem. Exemplo: 100.
- **Local do stop (preço):** define onde a operação deve ser encerrada em perda. Digite o preço ou clique em MOSTRAR STOP/ALVO e arraste a linha. A posição inicial da linha é apenas uma sugestão abaixo do mercado; ajuste-a antes de operar. Para vender, coloque acima da entrada.
- **Entrada pendente (preço):** preço da ordem limite ou stop. Para prévia de mercado, deixe zero. As ordens de mercado sempre usam a cotação atual, mesmo com esse campo preenchido.

O stop por preço é necessário para calcular o lote automaticamente: apenas risco e alvo em dinheiro não determinam simultaneamente o lote e a distância do stop. Os pontos não precisam ser digitados.

A boleta calcula o lote usando `OrderCalcProfit`, arredonda para baixo conforme o incremento do ativo e bloqueia quando o lote mínimo excederia o risco. Em seguida procura o preço de TP que produz o alvo em dólares com o volume calculado, respeitando os ticks inteiros de preço. O alvo efetivo é o primeiro tick que alcança o valor solicitado; pode ficar ligeiramente acima dele. Ambos os valores efetivos aparecem ao lado da distância em pontos.

Exemplo fictício de EURUSD em USD, contrato de 100.000, incremento de lote 0,01:

- Risco informado: US$ 50; alvo informado: US$ 100.
- Compra em 1,10020; stop em 1,09720.
- Lote: 0,16; risco estimado: US$ 48; referência: 300 pontos (ponto = 0,00001).
- TP: 1,10645; alvo estimado: US$ 100; referência: 625 pontos.

A diferença entre US$ 50 solicitado e US$ 48 estimado decorre do arredondamento do lote para baixo. O alvo usa o volume final: ele não é simplesmente duas vezes a distância do stop.

**Contas não denominadas em USD são bloqueadas nesta versão.** Não há conversão cambial automática de outras moedas. O painel lê saldo, patrimônio e margens da conta conectada; não identifica o plano ou capital inicial contratado da mesa.

## Prévia e execução

Com entrada pendente maior que zero, a prévia considera uma pendente e infere a direção pela posição do stop. Com entrada zero, mostra a direção válida a mercado para o stop escolhido. O tipo previsto aparece na linha do lote. Cada botão recalcula sua própria ordem no momento do clique.

Os botões permitem comprar/vender a mercado, Buy/Sell Limit e Buy/Sell Stop. Preços no lado errado, distância mínima inválida ou margem insuficiente bloqueiam o envio. O código faz `OrderCheck` antes de `OrderSend` e registra erros na aba Experts. A margem estimada usa `OrderCalcMargin` com reserva de 10% da margem livre por padrão.

Encerrar posições, cancelar pendentes e BE exigem dois cliques no mesmo botão em até cinco segundos. Encerrar fecha posições; Cancelar exclui pendentes. Para limpar ambas, use os dois botões. BE coloca SL na entrada, preserva TP e nunca piora um stop existente. Pode ser ignorado se o preço ainda não permitir a alteração. Não cobre automaticamente comissões ou swaps e não é um trailing stop.

Na PRÉVIA, arrastar o stop configura a próxima ordem e recalcula o lote. Nas linhas identificadas por ticket, arrastar o stop ou alvo envia uma modificação dessa posição ou pendente, preservando o volume. Os SL/TP já enviados permanecem no servidor se o painel for ocultado ou fechado.

## Parâmetros e escopo

- `InpMagic=17102026`: identificador das operações; deve ser maior que zero.
- `InpScope=SCOPE_MAGIC`: padrão gerencia o mesmo Magic em todos os ativos. Instâncias com o mesmo Magic compartilham operações.
- `SCOPE_SYMBOL`: gerencia todas as operações do ativo, incluindo manuais e de outros EAs.
- `SCOPE_ACCOUNT`: gerencia todas as posições/pendentes da conta.
- `InpDeviationPoints=10`: desvio solicitado ao servidor; é um parâmetro técnico, não o valor financeiro do risco.
- `InpBEOffsetPoints=0`: deslocamento técnico adicional do BE. Padrão zero significa preço de entrada.
- `InpFreeMarginReservePercent=10`: reserva usada na estimativa da margem.

Em netting, novas entradas são bloqueadas quando já existe posição ou pendente no ativo para evitar agregação. Use esse ativo exclusivamente pela boleta: operações externas posteriores ainda podem agregar-se à posição, e Magic não separa partes de uma posição netting. Em hedging, o gerenciamento é por ticket.

Campos e linha são reiniciados ao recarregar o EA ou mudar parâmetros. O stop começa em zero: defina-o antes de enviar uma ordem.

## Limites e validação

O risco do campo principal é por ordem. Há uma trava diária configurável para a conta inteira, descrita abaixo. Não há regras específicas da QT, filtro de notícias ou drawdown móvel da mesa. A aprovação do uso na mesa não é presumida. Perda e lucro reais podem variar com comissões, swaps, gaps e slippage. Margem disponível não é o risco permitido pela mesa.

Na demonstração do MT5, confira: risco/alvo em USD; stop digitado e arrastado; referências em pontos; compras/vendas; os quatro tipos de pendente; arredondamento do lote e do TP; bloqueio em conta não USD; margem insuficiente; BE e escopo de fechamento/cancelamento. Após retorno incerto de envio, confira a conta antes de repetir. Uma execução parcial pode deixar volume aberto.


## Trava diária por conta — v1.41

No gráfico, abra as propriedades do EA (F7) → **Parâmetros de entrada** e defina:

| Parâmetro | O que informar |
|---|---|
| `InpDailyProfitUSD` | Sua meta diária de lucro em USD, como número positivo. |
| `InpDailyLossUSD` | Seu stop diário de perda em USD, como número positivo. |
| `InpDailyAutoSession` | `true` para identificar automaticamente a abertura informada pela corretora. |
| `InpDailyFlattenAccount` | `true` encerra posições e cancela pendentes da conta ao travar. |

Os limites começam em zero para você escolher os valores. Na primeira ativação, zero significa que aquele limite está desativado. Se ambos forem zero e ainda não houver configuração salva, não há trava ativa. Uma configuração já salva é adotada mesmo se você recarregar o EA com esses campos zerados.

**Resultado monitorado:** soma dos resultados dos negócios no período, incluindo comissões, swaps e taxas registradas, mais lucro/prejuízo e swap de todas as posições abertas. Depósitos, retiradas, crédito, bônus e correções de saldo são excluídos. O resultado inclui operações manuais e de outros EAs; não é filtrado por Magic ou ativo. Posições carregadas de outro período entram com seu resultado flutuante integral, não apenas a variação desde a abertura do dia. Lançamentos extraordinários dependem da classificação enviada pela corretora.

Ao atingir a meta ou a perda definida, a trava é gravada em variáveis globais do terminal, identificadas por servidor e número da conta. Uma recuperação posterior do resultado não desfaz a trava. Remover/recolocar o EA ou reiniciar normalmente o mesmo MT5 não apaga o bloqueio.

Com `InpDailyFlattenAccount=true`, a trava cancela pendentes e fecha posições de **toda a conta**, mesmo que o escopo dos botões manuais seja apenas o Magic da boleta. Não há confirmação adicional quando o limite dispara. Falhas de liquidação são registradas na aba Experts e há novas tentativas enquanto o terminal estiver conectado e autorizado a negociar. Se houver exposição restante de uma liquidação travada, o início de outro período não libera novas entradas antes de limpar essa exposição.

**Limitação do MT5:** o EA bloqueia seus próprios botões; ele não revoga a permissão da conta nem desativa as ordens manuais do MT5 ou as de outros robôs. Com a liquidação ativa, tentará também fechar novas posições e cancelar novas pendentes criadas por outras origens durante a trava. Elas ainda podem ser abertas e causar custos/perdas antes do fechamento. Não é um bloqueio no servidor da corretora. Outros computadores/terminais não compartilham essas variáveis locais.

### Ativo e abertura automáticos

O ativo para novas ordens é sempre identificado pelo gráfico (`_Symbol`), sem digitar o nome. A referência de abertura da trava da conta é o ativo do primeiro gráfico que ativar a proteção nessa conta. Todas as instâncias no mesmo terminal compartilham essa referência, mesmo quando operam outros ativos. Passe o mouse na linha da trava para ver a referência e o horário previsto, no relógio do servidor.

O EA consulta as sessões de negociação da corretora e usa a **primeira abertura de cada data de negociação**. Pausas intradiárias não reiniciam a trava. Finais de semana seguem o calendário do ativo; por exemplo, um ativo com sessões 24/7 pode reiniciar no fim de semana. Na virada, um novo tick do ativo de referência confirma que a sessão iniciou antes de liberar um bloqueio antigo. Feriados e alterações especiais não publicados pela corretora podem adiar a liberação. Se as sessões estiverem indisponíveis, as entradas ficam bloqueadas em vez de presumir um horário.

Para um horário manual, escolha `InpDailyAutoSession=false` antes da primeira ativação e configure `InpDailyResetHour`, `InpDailyResetMinute` e `InpDailyWeekdaysOnly`. A política de abertura, ativo de referência e opção de liquidação são compartilhadas e ficam salvas na ativação inicial; mudar apenas esses parâmetros em outro gráfico não altera a política já registrada.

Os limites financeiros podem ser apertados durante o período. Aumentá-los não libera uma trava existente nem amplia o limite atual. Valores novos maiores podem passar a valer no próximo período; mantenha os mesmos parâmetros em todos os gráficos da conta. Se houver valores divergentes, o menor limite positivo prevalece durante o período.

### Verificação e alcance

A checagem ocorre a cada segundo enquanto o EA estiver carregado e antes de cada nova entrada pela boleta. Não garante execução exata no valor configurado: conexão, frequência de atualização, mercado fechado, gaps, slippage e rejeições podem produzir excedentes. Deixar o MT5 desligado ou desativar Algo Trading impede a liquidação automática; os SL/TP já enviados continuam no servidor. Um pico de lucro/prejuízo ocorrido enquanto a boleta estava desligada não pode ser reconstruído do histórico de posições abertas.

A lógica da trava e do calendário foi exercitada extraindo essas funções do fonte para um teste C++ com APIs de terminal simuladas (`validacao/test_daily_guard.py`). Os cenários cobrem limites, bloqueio persistente, contas distintas, nova abertura, falha de liquidação, sessões ausentes, fim de semana e pausa intradiária. **Isso não compila nem executa o EA no MT5.** Ainda é necessário compilar no MetaEditor e validar em conta demo, inclusive reiniciando o terminal durante uma trava.


## Linhas, arraste e mostrar/ocultar — v1.61

O visual original foi restaurado: **faixas verde e vermelha ativas**, sem forçar deslocamento dos candles. As etiquetas ficaram menores e encostadas à borda direita. `InpShowRiskZones=true` e `InpReserveRightMargin=false` são os padrões atuais. Esses parâmetros têm nomes novos para não herdar a configuração visual anterior salva pelo Testador.

### Mostrar e ocultar

O botão alterna entre **MOSTRAR STOP/ALVO** e **OCULTAR STOP/ALVO**. Ocultar remove apenas os desenhos desta boleta e desliga a exibição dos níveis nativos de negociação nesse gráfico; não exclui indicadores de terceiros, não fecha posições nem cancela ordens e não retira SL/TP do servidor. Mostrar restaura a visualização. Remover o EA restaura a configuração de níveis nativos e deslocamento do gráfico que existia ao carregá-lo.

### Arrastar na prévia

1. Defina risco e alvo em USD e clique em MOSTRAR STOP/ALVO.
2. Selecione a linha ou etiqueta vermelha/verde (dois cliques, se necessário).
3. Arraste verticalmente e solte. Aguarde cerca de meio segundo para o ajuste estabilizar no Testador.
4. Arrastar o **stop** altera o preço e recalcula o volume para preservar o risco em dinheiro. O lote é arredondado conforme o ativo; a perda efetiva pode ser menor que o orçamento.
5. Arrastar o **alvo** converte o preço escolhido em um valor financeiro com o volume da prévia e atualiza o campo de alvo em USD.

Enquanto houver um movimento pendente, o redesenho não reposiciona as linhas; novas entradas pela boleta são recusadas até o ajuste terminar. Preços inválidos, alvo no lado de perda ou stop incompatível com lote mínimo/margem são rejeitados. A entrada de mercado acompanha a cotação, e o plano é recalculado no envio. Ajustes por centavos/ticks podem modificar um pouco o nível final do alvo.

### Arrastar posições ou pendentes existentes

As linhas e etiquetas vermelhas/verdes identificadas por **ticket** também são arrastáveis. Soltar a linha envia uma alteração de **SL ou TP daquela operação**. Isso é uma ação de negociação, diferente de ocultar desenhos.

- O lote executado ou já enviado não muda.
- Em uma posição, preserva o outro nível de proteção.
- Em uma pendente, preserva entrada, expiração, stop-limit e volume.
- A corretora pode rejeitar a alteração por distância mínima, freeze level, mercado fechado, conexão ou outras regras. Confira a mensagem e os níveis efetivos no terminal.
- Arrastar um stop para mais longe pode aumentar o risco da posição existente: não há redução automática do lote executado para manter o risco inicial. O risco em USD do painel continua sendo o orçamento da próxima ordem.
- Se o retorno da modificação for incerto, confira a conta antes de repetir. O EA não repete automaticamente um envio de ajuste rejeitado.

A linha azul continua mostrando o resultado flutuante da posição, mais swap. Comissões já cobradas não entram nessa etiqueta. Prévia e pendentes não inventam um resultado flutuante. Os valores de alvo/stop são estimativas desde a entrada, sem custos e variações de execução.

As cores e o arraste só se aplicam ao ativo do gráfico e ao escopo configurado. A trava diária continua considerando a conta inteira. Em níveis fora da escala visível ou gráficos estreitos, etiquetas podem não aparecer; o EA não força a escala vertical. Etiquetas próximas usam deslocamento com uma conexão até o nível para não se cobrirem no BE.

### Atualizar e verificar

Pare o teste, substitua `BoletaRisco.mq5`, recompile com **F7 no MetaEditor** e reinicie. Confira **v1.61 pronta**. Faça três verificações antes de usar fora da simulação:

1. Mostrar → ocultar → mostrar deve retirar e recolocar os desenhos sem alterar ordens/proteções.
2. Na prévia, mover o stop deve alterar lote e distância, mantendo o orçamento em USD.
3. Com uma posição simulada aberta, mover stop/alvo deve alterar somente o nível escolhido e preservar lote e o outro nível.

A lógica de recálculo, estabilização, etiquetas arrastáveis, modificação por ticket e alternância mostrar/ocultar passou em testes de funções extraídas para C++ com APIs simuladas (`validacao/`). **Esta versão não foi compilada no MetaEditor nem executada no MT5 neste ambiente.** A interação do mouse no Testador ainda depende de validação no terminal do usuário; se o terminal não mover objetos, use o preço no painel para configurar a prévia e valide o arraste num gráfico normal da conta demo.

Referências oficiais: [prioridade de clique de objetos](https://www.mql5.com/en/docs/constants/objectconstants/enum_object_property), [modificação de posição por ticket](https://www.mql5.com/en/docs/standardlibrary/tradeclasses/ctrade/ctradepositionmodify), [modificação de pendente](https://www.mql5.com/en/docs/standardlibrary/tradeclasses/ctrade/ctradeordermodify).

## Painel compacto e recolhível — v1.61

- Risco e alvo lado a lado, controles escuros e gerenciamento separado das entradas.
- Clique em **−** para recolher; **+** expande. Os campos mantêm seus valores.
- O cabeçalho recolhido mantém ativo e resultado flutuante do escopo selecionado. Cada etiqueta de entrada no gráfico mantém o resultado da sua própria posição.
- Resultado flutuante: lucro/prejuízo atual mais swap, sem antecipar custos de fechamento. Moeda real da conta; execução da boleta exige conta USD.
- Recolher não esconde as linhas, modifica SL/TP, cancela ordens nem encerra posições. A trava diária continua ativa. Confirmações pendentes são desarmadas.
- Passe o mouse sobre saldo/livre para ver patrimônio, margem usada e nível de margem; sobre o escopo para ver contagens.
- O desenho aprovado é ilustrativo: objetos nativos do MT5 podem ter diferenças de aparência. Não há animação ou gráfico novo.

## Correção v1.61 — armazenamento da trava diária

O controle compartilhado é reutilizado quando já existe. Antes, a tentativa repetida de criação retornava erro e bloqueava o processamento diário após o primeiro ciclo. A correção preserva o estado salvo, os limites e a sincronização entre gráficos; falhas reais continuam bloqueando entradas e agora incluem código de diagnóstico.

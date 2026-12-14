# BoletaRisco + Copy local 2.05 — experimental, contas em USD

O mesmo EA contém os modos **COPY_OFF / COPY_LEADER / COPY_FOLLOWER**. A boleta estável v1.61 foi preservada no pacote anterior; esta versão está numa pasta separada.

**Para o teste solicitado sem outros MT5, siga [COMECE-AQUI-CURSOR.md](COMECE-AQUI-CURSOR.md).** Não é preciso compilar ou instalar o EA para rodar o modelo Python.

## Estado real da entrega

- Fonte `BoletaRisco.mq5` + módulo `CopyLocal.mqh` implementados.
- Três abas (OPERAR, REGRAS, COPIADOR) e uma faixa de status sempre visível. REGRAS mostra, só para leitura, os valores dos parâmetros. COPIADOR mostra modo, grupo, conta, líder, risco, estado e botão de ativar/pausar.
- O copy é desligado por padrão. Quando escolhido, inicia pausado.
- Simulação Python com três contas virtuais executada; relatório HTML interativo incluído.
- Funções selecionadas extraídas de MQL5 foram testadas em C++ com APIs simuladas. Isso não compila o EA inteiro.
- **Esta versão não foi compilada no MetaEditor ou executada em MT5 neste ambiente.** Não há EX5 novo neste ZIP. Um EX5 da versão antiga continua sem copiador.
- A lista central de receptoras e controle remoto de risco/pausa de cada uma ainda não estão implementados: nesta versão cada seguidora configura seu próprio risco e pausa na sua aba/instância.

## Futuro teste entre terminais reais de demonstração

Esta etapa é separada e NÃO é necessária para o simulador. Requer consentimento para preparar um ambiente com os terminais e as contas demo; não é feita pelo Cursor apenas ao abrir este pacote.

1. Copiar **os dois fontes** `BoletaRisco.mq5` e `CopyLocal.mqh` para a mesma pasta MQL5/Experts/BoletaRisco em cada instalação.
2. Compilar o MQ5 no MetaEditor. Corrigir qualquer erro antes de continuar. O arquivo EX5 resultante é o mesmo para líder e seguidoras.
3. Um terminal por conta, todos no mesmo computador/VPS e no mesmo usuário do Windows, com acesso à mesma pasta `Terminal/Common/Files`. Não é um copiador remoto por internet. Não exige DLL nem credenciais adicionais no painel.
4. Líder: escolher COPY_LEADER, grupo GRUPO01, manter `InpMagic` reservado à boleta. A conta líder é a própria conta conectada.
5. Seguidoras: escolher COPY_FOLLOWER, mesmo grupo, preencher login **e servidor exatos** da líder, definir risco individual em `InpCopyRiskUSD`. O magic do copy é diferente do magic manual.
6. Todas as contas do copy precisam ser denominadas em USD; as seguidoras precisam ser HEDGING. A v2.02 aceita contas classificadas pelo terminal como DEMO, REAL ou CONTEST. Seguidora netting continua sendo rejeitada na inicialização. O modo COPY_OFF mantém a boleta manual.
7. Aguardar a primeira sincronização e clicar em **ATIVAR NOVAS COPIAS** em cada seguidora e na líder antes de criar uma nova operação. Primeira conexão ignora operações já abertas. Pausar impede novas cópias e continua os ajustes/saídas das existentes.
8. Validar na aba Negociação de cada terminal os tickets, volumes, SL/TP e resultados. Diferenças de preço e execução entre contas são possíveis.

## Parâmetros do copy

| Campo | Função |
|---|---|
| InpCopyRole | COPY_OFF, COPY_LEADER ou COPY_FOLLOWER |
| InpCopyGroup | Grupo compartilhado, 1–24 letras/números, `_` ou `-` |
| InpCopyLeaderLogin | Apenas seguidora: login da líder |
| InpCopyLeaderServer | Apenas seguidora: servidor exato da líder |
| InpCopyMagic | Magic reservado às cópias, diferente de InpMagic |
| InpCopyRiskUSD | Risco monetário de **cada nova entrada** na seguidora |
| InpCopySymbolMap | Mapeamento explícito: `USTEC.Qraw=USTEC;EURUSD=EURUSD.a` |
| InpCopyMaxAgeSeconds | Idade máxima do snapshot/cotação; padrão 10 segundos |
| InpCopyMaxEntryDeviationPoints | Desvio de entrada a mercado tolerado, em pontos da seguidora; padrão 100 |

O mapa não confirma que dois símbolos representam o mesmo contrato. Confira especificação e escala de preços; nomes semelhantes podem ser produtos diferentes. Não há detecção aproximada de símbolos.

## Operações e regras

- Origem: posições e pendentes com `InpMagic` da boleta, em todos os ativos da líder. Reserve esse magic para ela. Operações manuais feitas pelos botões nativos do MT5 não são origem automaticamente.
- Tipos: compra/venda a mercado, buy/sell limit, buy/sell stop. Stop-limit não é suportada: a publicação é suspensa se houver uma pendente desse tipo na origem.
- Uma fotografia completa (snapshot) é publicada a cada 500 ms. A seguidora lê e reconcilia a cada 500 ms. Operações que abrem e fecham entre publicações podem não ser vistas.
- Grupo + login + servidor identificam a origem. Handles exclusivos evitam duas instâncias publicadoras da mesma líder/grupo ou duas receptoras da mesma conta/grupo.
- Recebimento exige arquivo completo, versão correta, origem correta e idade válida. Ausência de arquivo, snapshot antigo ou inválido não manda fechar posições.
- Entradas exigem SL inicial válido, cálculo por OrderCalcProfit, lote arredondado para baixo, verificação de risco e margem e OrderCheck no servidor. Não tenta copiar sem proteção.
- TP e SL seguem **preços** da origem, ajustados ao tick do destino; lote e risco inicial são próprios da seguidora. Alvo em dólares pode diferir por spread e especificação.
- Arrastar o SL após entrar mantém o lote aberto; pode aumentar o risco monetário. A configuração de risco controla novas entradas, não limita automaticamente todas as alterações posteriores do líder.
- SL para BE, TP, ajustes de pendentes, cancelamentos e encerramentos são reconciliados. Remover totalmente o SL não é propagado.
- Redução parcial usa proporção do volume inicial, arredondada ao passo de lote. Pode fechar mais cedo quando o restante fica abaixo do mínimo. Aumentos de volume/inversões da origem não são replicados.
- Pendente executada na líder, mas ainda pendente na seguidora: cancela a pendente local e não abre mercado para perseguir o preço. Se a seguidora já executou, acompanha a posição existente. Pode haver exposição divergente temporária.
- Pendentes parcialmente executadas na origem podem produzir identificadores simultâneos/duplicados e suspender leitura. Precisam de revisão manual; este fluxo não está certificado.
- Cada origem/ID recebe um registro persistente antes do envio. Retorno incerto/rejeitado após tentativa não gera reenvio de entrada. A interface pede revisão manual; o grupo não deve ser alterado apenas para forçar reenvio.
- Uma cópia encerrada por SL/TP ou manualmente na seguidora não é reaberta enquanto a origem mantém o mesmo ID.
- Reconexão e reativação não entram em operações ignoradas durante pausa. Após reiniciar o EA, é preciso ativar novas cópias novamente.
- A identificação local usa magic e comentário da ordem. Brokers que reescrevem comentários podem impedir acompanhamento; esse comportamento requer validação demo. Não há garantia de execução exatamente uma vez entre corretoras.
- Modificações/saídas podem ser novamente tentadas em snapshots seguintes; sempre confira rejeições no Diário. Não há fila remota garantida ou confirmação central na líder.

## Trava diária

Cada conta usa a trava diária da boleta (meta/stop em USD) e sua sessão de referência. A trava é avaliada independentemente da comunicação do copy. Com `InpDailyFlattenAccount=true`, atingir limite tenta fechar **toda a exposição da conta**, incluindo operações fora do copy. Essa política é a mesma da boleta base, não apenas por grupo.

Bloqueio é persistente no terminal, não uma restrição imposta pelo servidor. Remover o EA/desligar o terminal interrompe monitoramento. SL/TP enviados continuam no servidor. O EA não impede ordens pelos botões nativos do MT5.

## O que o teste virtual cobre e não cobre

`simulador/model.py` é um **modelo independente em Python** das regras e do formato BRC2; não é interpretador MQL5. Corretora virtual, preços/contratos simplificados, sem spread, comissão, swap, liquidez, latência, indisponibilidade real de disco ou sessão real de bolsa. A trava do modelo é um estado ilustrativo; não simula todo o calendário diário da boleta. A lógica de calendário da boleta é exercitada separadamente nos testes extraídos.

`validacao/` contém testes opcionais para desenvolvedor que precisam de Python + compilador g++. Eles compilam funções extraídas em C++ com mocks, não um EX5. O usuário não precisa deles para o cenário no Cursor.

Não há quantidade de contas certificada. O código limita a 200 itens ativos da origem por snapshot; isso não é limite de receptoras. Comece com uma líder e duas seguidoras demo antes de medir capacidade maior.

## Referências técnicas

- Pasta compartilhada e publicação por arquivo: https://www.mql5.com/en/docs/files/filemove
- Identificador de posição e ligação com ordem de abertura: https://www.mql5.com/en/docs/constants/tradingconstants/positionproperties
- Modificação de ordem pendente: https://www.mql5.com/en/docs/standardlibrary/tradeclasses/ctrade/ctradeordermodify

Este pacote não confirma autorização da QT ou de outra mesa para usar copiador. A permissão do serviço continua uma questão separada da implementação.

## Correção 2.01

Corrigida a consulta do modo de validade das pendentes: `ORDER_TYPE_TIME` no lugar do identificador inexistente `ORDER_TIME_TYPE`. Esse erro causava os três diagnósticos mostrados pelo MetaEditor. Novo teste compila o corpo real de CopySync com APIs simuladas e verifica modo/expiração, ausência de ajuste repetido, rejeição e cancelamento de pendente atrasada. A compilação do EA inteiro no MetaEditor continua pendente.

## Alteração 2.02 — contas das mesas

Por solicitação do usuário, removida a restrição ACCOUNT_TRADE_MODE_DEMO na inicialização e na verificação periódica. Uma conta de avaliação pode ser classificada como REAL pelo MT5; essa classificação não determina sozinha a natureza econômica da conta. Continuam obrigatórios USD, seguidora HEDGING, conta vinculada ao iniciar, grupo e origem exatos, primeira sincronização sem copiar operações antigas, pausa inicial, trava diária e prevenção de duplicação.

Esta alteração permite inicializar nessas contas; não certifica compatibilidade com QT/GFT nem autorização da mesa. A versão 2.01 foi compilada pelo usuário sem erros; a 2.02 ainda precisa ser compilada no MetaEditor e a cópia entre terminais ainda não foi validada.

## Diagnóstico 2.03 — permissões de negociação

A mensagem genérica de habilitar EA foi separada em cinco causas: desconexão, Algo Trading do terminal, permissão do EA no gráfico, permissão de negociação da conta e permissão de EA da conta. Ao iniciar e quando esses estados mudam, a aba Experts registra todos os indicadores. O diagnóstico não envia ordens e não remove verificações. A mensagem completa também fica na dica de mouse do status.

Após compilar e reaplicar, abra a aba OPERAR para ler o motivo específico ou Ctrl+T → Experts para ver a linha `BoletaRisco permissoes`. Não é necessário clicar em Comprar/Vender para gerar esse diagnóstico. Se a conta negar negociação por EA, os parâmetros locais não podem substituir a permissão do servidor. A v2.03 ainda precisa de compilação no MetaEditor do usuário.

## Correção 2.04 — alternar direção arrastando a prévia

O stop da prévia agora pode cruzar a entrada: abaixo indica compra, acima indica venda. A validação usa a cotação atual, o spread e a distância mínima do broker, então preços muito próximos podem ser recusados. O alvo em dólares é mantido e reposicionado no lado correspondente; o lote é recalculado com o mesmo risco USD. Apenas mover o alvo não muda o lado.

Isso é exclusivamente uma prévia, não envia ordens e não inverte uma posição existente. Depois de conferir o plano, o usuário escolhe Comprar ou Vender mercado (ou o tipo de pendente). Stop/alvo de posições abertas mantêm o fluxo separado de modificação.

Testes extraídos passaram: compra→venda→compra, pendentes limite/stop, risco/alvo mantidos, rejeição dentro do spread e rollback, além dos testes de ajuste de posições existentes. A v2.04 ainda precisa ser compilada e o mouse validado no MT5.

## Interface 2.05 — Ninja + EdgeProX, branco suave e petróleo

Implementada a opção aprovada: painel branco suave (243,242,238), destaque verde-petróleo (21,111,115), compra verde e venda vermelha. Gerenciamento separado por título próprio, com BE e botões de encerrar/cancelar neutros. Abas OPERAR/COPIADOR indicam a seleção ativa. Labels de resultado e erros usam cores escuras com contraste adequado no fundo claro.

O painel aberto mede 320 × 469 pixels (2.06; era 320 × 538), com os dados logo abaixo das abas; recolhido continua com 38 pixels de altura. Coordenadas são absolutas, o cadastro ignora controles repetidos e a lista é reiniciada na inicialização. Isso elimina o deslocamento relativo acumulável que deixava um espaço vazio no topo.

Linhas de entrada/stop/alvo continuam no gráfico principal, com etiquetas à direita e faixas verde/vermelha. A linha de preço fica ao fundo do painel; SL/TP e suas etiquetas continuam selecionáveis. Não há um segundo gráfico dentro da boleta, novo seletor de login ou campos de preço com spinner personalizado: a aparência usa objetos nativos do MT5, podendo diferir da ilustração aprovada.

Os parâmetros de risco, grupo, líder/seguidor e a lógica de execução/trava/cópia permanecem como antes. Confira seus parâmetros ao reaplicar o EA; reiniciar o EA não é uma autorização para enviar uma ordem. Esta alteração visual não libera uma permissão de negociação negada pela conta.

Atualizar: substituir BoletaRisco.mq5 e CopyLocal.mqh na mesma pasta, compilar BoletaRisco.mq5 com F7 no MetaEditor e conferir erros/avisos. Reaplique no gráfico e verifique aba, cores, campos e arraste. Fonte 2.05 ainda não compilado nem executado no MT5 deste ambiente.


## v2.06 — layout e Lote 1
Veja `ALTERACOES-2.06.md`: novo painel (abas OPERAR/REGRAS/COPIADOR e faixa de status), limites de trades e posições, pausa após stop, botão PARC, BE automático, risco em % e persistência dos campos ao trocar o timeframe, etiquetas sem cobrir velas, fechamento por horário, filtro de notícias, alertas, atalhos e diário CSV. Fonte ainda não compilado no MetaEditor deste ambiente: compile com F7 e teste em demo.

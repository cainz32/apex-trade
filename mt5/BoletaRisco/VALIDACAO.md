# Verificação desta entrega

- Cenário Python: **17 etapas concluídas**, 1 líder e 2 seguidoras virtuais. Ao final, ambas estão sem operações abertas.
- Testes do modelo Python: **30 testes passaram** (`python -m unittest discover -s simulador -p "test_*.py" -v`).
- Seis scripts opcionais em `validacao/` passaram: trava diária/calendário/resultado, linhas e botões, arraste da prévia, arraste de posições/pendentes e mostrar/ocultar, recolher/expandir e funções do copiador.
- Funções reais extraídas do módulo do copiador: CopyReceive, CopyRoundVolume, CopyResultOK e CopyCollect. Compiladas como C++ após adaptação de declaração de arrays, com APIs simuladas. Isso NÃO é compilação MQL5.
- Análise estrutural: delimitadores balanceados, campos da interface existentes, nomes de funções sem duplicatas e retorno de negociação conferido na instância CTrade correta.
- Boleta estável v1.61 preservada byte a byte em sua pasta original, conferida com o ZIP anterior.
- Arquivos `simulador/saida/resultado.json` e `relatorio.html` foram produzidos pela execução local do modelo.

## Ainda não verificado

O EA 2.01 inteiro não foi compilado no MetaEditor nem executado em MT5. Não houve execução de três terminais, conexão com contas demo/reais, ordens de corretora ou teste de sincronização real entre processos MT5. Aparência final da nova aba, comportamento de comentários do broker, latência, preenchimentos parciais, permissões de arquivo e calendários do broker dependem de validação posterior.

O simulador Python é um modelo independente; os testes do modelo não certificam todo o adaptador MQL5. A compilação já relatada pelo Cursor na conversa foi da **v1.61**, não desta v2.01.

### Correção 2.01

Teste do corpo real de CopySync passou com a constante válida ORDER_TYPE_TIME. A nova cobertura não define o identificador inválido e verifica leitura de validade/expiração, idempotência e rejeições. Não é compilação integral MQL5. O simulador Python não foi alterado por esta correção.

### Alteração 2.02

Removido o filtro por tipo DEMO a pedido do usuário. Mantidas moeda USD, conta seguidora HEDGING e identidade da conta/origem. Compilação relatada pelo usuário: v2.01 sem erros. A v2.02 não foi compilada no MetaEditor neste ambiente e não houve execução de ordens entre terminais.

Teste adicional da inicialização (CopyInit extraído com APIs simuladas) passou para classificações DEMO, REAL e CONTEST. Rejeições de moeda não USD, seguidora netting, identidade igual à origem, grupo inválido, magic conflitante e arquivo indisponível permanecem verificadas. A versão não foi conectada a contas de mesa neste ambiente.

### Diagnóstico 2.03

Funções TradingBlockReason, TradingReady e PermissionDiagnostic extraídas e verificadas com APIs simuladas: desconexão, terminal, EA no gráfico, negociação na conta e EA na conta. Registro sem repetição a cada timer e notificação de liberação verificados. A mudança não remove checagens de permissão nem envia operações para diagnosticar. Testes extraídos do copy passaram após a alteração. A v2.03 ainda não foi compilada no MetaEditor do usuário.

### Correção 2.04

Teste extraído da prévia passou com cruzamento do stop nos dois sentidos (mercado e pendentes), orçamento preservado, TP no lado correto, rejeição dentro do spread e restauração do preço anterior. Teste de arraste de posições/pendentes existentes passou. Não houve compilação integral do EA no MetaEditor nem execução MT5 neste ambiente.

### Interface 2.05

Teste real extraído dos helpers de UI: 50 recriações sem duplicar cadastro ou mover coordenadas, alternância das abas com indicação de cor, recolher/expandir e preservação dos campos passaram com APIs simuladas. Contraste dos textos pequenos e botões conferido matematicamente (mínimo 4,5:1 nas combinações testadas). Verificada remoção da mudança relativa de Y na inicialização.

Também passaram os oito scripts anteriores de trava, linhas, prévia e arraste, painel, copy, contas e diagnóstico. Isso não é compilação integral MQL5 nem teste de desenho/mouse no terminal. A aparência real, a compilação da 2.05 e as permissões/execução do broker ainda precisam de confirmação no MT5.

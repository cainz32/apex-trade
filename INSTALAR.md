# Apex Terminal v0.2.0 + BoletaRisco 2.07: como instalar

> **Atualizado para Apex 0.4 + BoletaRisco 2.08.** As linhas de ordem no gráfico (arrastar SL/TP, × para fechar) precisam da EA **2.08**; a ordem em 1 clique (lote fixo, stop/alvo opcionais) precisa da **2.09**; o calendário econômico em tempo real precisa da **2.11**; a execução mais rápida (100 ms) é da **2.12**: copie de novo os 3 arquivos da pasta da EA para o MT5 e compile (F7).

Esta versão faz da **BoletaRisco** a execução principal do Apex. A boleta do Apex (botão **Boleta** no topo) envia pedidos para a EA, e a EA executa com as mesmas regras do painel dela: trava diária, pausa, notícias, spread, limites, margem e lote por risco.

Rode **um comando por vez** no PowerShell e espere terminar antes do próximo. Se algo der erro, pare e me mande a mensagem.

> A ponte aceita conta **DEMO, REAL e de mesa**. Mesmo assim, faça o primeiro teste numa DEMO. Numa conta que não seja DEMO, a confirmação da boleta mostra um aviso em laranja.

---

## Jeito recomendado: instalador (`Apex-Terminal-Setup-0.2.0.exe`)

O instalador já traz tudo: o Apex, o Python 3.14, o conector com o MT5 e os arquivos da BoletaRisco. Não precisa de Node, `npm` nem `start-connector.bat`.

1. **Feche** o Apex antigo e a janela do `start-connector.bat`, se estiverem abertos.
2. **Rode** `Apex-Terminal-Setup-0.2.0.exe`. O Windows deve avisar "O Windows protegeu o computador", porque o app ainda não tem assinatura digital. Clique em **Mais informações → Executar assim mesmo**.
3. **Instale.** Pode deixar a pasta padrão. Ele cria um atalho na área de trabalho e no Menu Iniciar.
4. **Abra o Apex Terminal pelo atalho.** Ele inicia o conector sozinho, aparece "Iniciando o conector com o MetaTrader 5…" e o gráfico abre. Ao fechar o Apex, o conector também fecha.
5. **EA:** no Apex, abra **Configurações (ícone no canto superior direito) → Pasta da EA**. Copie os três arquivos (`BoletaRisco.mq5`, `CopyLocal.mqh`, `ApexBridge.mqh`) para `MQL5\Experts\BoletaRisco` do MT5 e siga os passos **4, 5 e 7** abaixo (compilar, ligar a ponte e testar).
6. **Configuração** (trava DEMO, logins): **Configurações → Configuração** abre o arquivo `apex.env`. Depois de mudar algo nele, feche e abra o Apex.
7. Se o conector der problema, **Configurações → Registros** abre o log (`conector.log`). Me mande o conteúdo.

O MT5 precisa estar aberto e logado. Se o `start-connector.bat` antigo estiver rodando, o Apex usa ele em vez de abrir outro.

---

## Jeito manual (sem instalador, para desenvolvimento)

## 1. Feche tudo

Feche o Apex e a janela do conector (`start-connector.bat`). No PowerShell que roda o app, aperte `Ctrl+C`.

## 2. Copie os arquivos do Apex

Extraia o ZIP em `Downloads`. Vai aparecer a pasta `Apex-v0.2.0`.

```powershell
Copy-Item -Recurse -Force "$env:USERPROFILE\Downloads\Apex-v0.2.0\apex-terminal\*" "$env:USERPROFILE\Downloads\APEX_TERMINAL_v0.1.1_PY314\apex-terminal\"
```

Isso substitui só o código. `node_modules`, `.venv` e seu `backend\.env` continuam como estão. Não há dependência nova para instalar.

## 3. Instale a BoletaRisco 2.07 no MT5

No MT5: **Arquivo → Abrir pasta de dados**. Entre em `MQL5\Experts\` e abra (ou crie) a pasta `BoletaRisco`. Copie para lá os **três** arquivos da pasta `mt5\BoletaRisco` do ZIP:

- `BoletaRisco.mq5`
- `CopyLocal.mqh`
- `ApexBridge.mqh` (novo)

## 4. Compile

Abra `BoletaRisco.mq5` no MetaEditor e aperte **F7**. Precisa terminar com **0 errors**. Se aparecer erro, me mande um print da aba Erros: eu corrijo.

## 5. Ligue a ponte na EA

1. Com o MT5 logado (de preferência numa conta **DEMO** para o primeiro teste), abra o gráfico **EURUSD**.
2. Arraste a BoletaRisco para o gráfico.
3. Na aba **Entradas**, mude `InpApexBridge` para **true**. Os outros parâmetros continuam como você usa.
4. Na aba **Comum**, deixe "Permitir Algo Trading" marcado. O botão **Algo Trading** do MT5 precisa estar verde.
5. O painel da EA deve mostrar: `v2.07 pronta. Ponte Apex ligada.`

Para operar outro ativo pelo Apex, abra a BoletaRisco também no gráfico dele. É uma EA por ativo.

## 6. Abra o conector e o Apex

```powershell
cd "$env:USERPROFILE\Downloads\APEX_TERMINAL_v0.1.1_PY314\apex-terminal"
```

```powershell
Start-Process scripts\start-connector.bat
```

```powershell
npm.cmd run build:web
```

Deve terminar com `built in`. Depois:

```powershell
npm.cmd run dev:desktop
```

## 7. Teste na DEMO

1. No Apex, clique em **Boleta** (barra superior).
2. A faixa verde deve dizer: **BoletaRisco 2.07 conectada · conta DEMO** (ou REAL, na conta da mesa).
3. Digite o **Stop (preço)**. Em cerca de 1 segundo, a linha de stop aparece no gráfico do MT5 e o **Lote EA** aparece na boleta.
4. Clique em **COMPRAR** ou **VENDER**, confira o resumo e clique em **Confirmar**.
5. A resposta da EA aparece na boleta, com o ticket. Confira a posição no MT5 e no painel **Posições** do Apex.
6. Teste também **BE**, **Parc**, **Encerrar** e **Cancelar**. Cada um pede confirmação.

Se a faixa ficar amarela, o texto dela diz o motivo (EA não aberta no gráfico, ponte desligada, Algo Trading desligado...).

---

## Contas da mesa e trava de DEMO

- Por padrão, a ponte executa em qualquer conta: DEMO, REAL ou de mesa. Confirme antes se a sua mesa permite software externo ligado ao MT5.
- Para voltar a travar só em DEMO: `InpApexDemoOnly=true` na EA **e** `APEX_BRIDGE_DEMO_ONLY=true` em `apex-terminal\backend\.env`. Com a trava ligada, os logins listados em `InpApexAllowedLogins` / `APEX_BRIDGE_ALLOWED_LOGINS` continuam liberados.
- O envio direto antigo pelo Python continua desligado e só DEMO. Ele não é usado pela interface.

## O que ainda não foi testado

- A EA 2.07 **não foi compilada** aqui (não há MetaEditor neste ambiente). A lógica da ponte foi testada compilando o código em C++ com o MT5 simulado (21 cenários), e os testes que já vinham com a EA continuam passando.
- O Apex foi testado com um MT5 e uma EA simulados: a ida e volta da ordem funcionou. Falta o teste real no seu PC, que é o passo 7.

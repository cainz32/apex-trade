# Apex Trade

Ferramentas de trading para MetaTrader 5, tudo num lugar só.

| Projeto | O que é | Pasta |
|---|---|---|
| **Apex Terminal** | Plataforma de gráficos e operação ligada ao MT5: desenhos estilo TradingView, boleta com prévia no gráfico, várias contas, guarda-costas de risco, trava do dia, Apex Móvel (celular) e o **Trade Brain** (revisão, evolução, estudo de casos e coach). | `apex-terminal/` |
| **Trade Journal** | Diário de trading: dashboard, diário, vitrine dos melhores trades com o gráfico de cada operação, análises, prop firms, estudos e fundos animados. Funciona no Windows, no navegador e no celular, com conta na nuvem opcional. | `trade-journal/` |
| **BoletaRisco** | EA do MT5 que executa as ordens do Apex com as regras de risco. | `mt5/BoletaRisco/` |

## Baixar

Os instaladores ficam em **[Releases](../../releases)**:

- `instalador-N`: Apex Terminal para Windows
- `linux-N`: Apex Terminal para Linux (AppImage e .deb)
- `journal-N`: Trade Journal para Windows

Trade Journal no navegador (PC e celular): **https://cainz32.github.io/trade-journal-site/**

## Como os instaladores são gerados

A cada mudança enviada ao ramo `main`, o GitHub Actions gera os instaladores sozinho e publica em Releases. Também dá para rodar à mão em **Actions → (escolha o instalador) → Run workflow**.

Veja `INSTALAR.md` para instalar e ligar ao MT5.

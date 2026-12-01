## Por quê

A avaliação geral antes da entrega achou quatro erros, cada um reproduzido por um teste antes da correção:

1. **Ações de graça (grave).** `POST /operacoes` aceitava `TRANSFERENCIA_ENTRADA` e `TRANSFERENCIA_SAIDA`. Uma ENTRADA avulsa criava ações sem descontar saldo, e elas podiam ser vendidas por dinheiro da carteira. Uma SAIDA avulsa deixava a posição negativa sem checagem.
2. **Compras simultâneas.** Duas compras ao mesmo tempo (duas abas, clique duplo) liam o mesmo saldo: o saldo podia ficar negativo, e a segunda gravação do cache de posição estourava como erro 500.
3. **Rendimento misturando moedas.** A série do gráfico "Evolução patrimonial" somava o ganho de ações dos EUA em dólar com o das brasileiras em real.
4. **Menu do celular preso.** Depois de aberto uma vez, o menu lateral não fechava mais ao navegar: a animação de entrada (`motion.js`) mantinha o quadro final com `fill: both`, e ele vencia o CSS.

## O que muda

- `POST /operacoes` aceita só COMPRA e VENDA (422 para os outros tipos). Transferência continua só por `POST /operacoes/transferencias`.
- Compra, venda, transferência e cancelamento travam a linha da carteira (`SELECT ... FOR UPDATE`) antes de ler o histórico.
- A série de rendimento converte o ganho de ações dos EUA para reais.
- A animação de entrada usa `fill: backwards` e devolve o `transform` ao CSS no fim.

## Impacto

- `OperacaoService`, `CarteiraRepository` e `RendimentoService`.
- `motion.js`.
- Testes: `OperacaoIntegrationTest`, `CompraConcorrenteIntegrationTest` (novo), `RendimentoServiceTest` e `entrega_regression.py`.
- Nenhum endpoint novo e nenhuma coluna nova.

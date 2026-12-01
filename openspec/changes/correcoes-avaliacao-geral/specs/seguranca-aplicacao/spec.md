## ADDED Requirements

### Requirement: Operação avulsa só compra ou vende
`POST /operacoes` SHALL aceitar apenas os tipos COMPRA e VENDA e SHALL responder 422 para TRANSFERENCIA_ENTRADA ou TRANSFERENCIA_SAIDA, sem gravar nada. Transferências só nascem em pares por `POST /operacoes/transferencias`.

#### Scenario: Entrada avulsa recusada
- **WHEN** um usuário envia `POST /operacoes` com tipo TRANSFERENCIA_ENTRADA
- **THEN** o sistema responde 422 e a posição do usuário continua vazia

### Requirement: Operações da mesma carteira em fila
Compra, venda, transferência e cancelamento SHALL travar a carteira antes de checar saldo e posição, para que operações simultâneas da mesma carteira nunca deixem o saldo ou a posição negativos nem respondam erro interno.

#### Scenario: Compras simultâneas além do saldo
- **WHEN** seis compras de R$ 30.000 chegam ao mesmo tempo numa carteira com R$ 100.000
- **THEN** exatamente três são gravadas, as demais respondem saldo insuficiente (422) e o saldo final é R$ 10.000

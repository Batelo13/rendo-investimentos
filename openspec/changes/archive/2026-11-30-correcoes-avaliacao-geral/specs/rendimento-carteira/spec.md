## ADDED Requirements

### Requirement: Série de rendimento em reais
A série de rendimento SHALL estar em reais: o ganho de ações dos EUA é convertido pelo câmbio gravado na operação (o da venda, no realizado; o da operação mais recente do grupo, no não realizado).

#### Scenario: Ação dos EUA com dólar a 5,00
- **WHEN** a carteira compra 10 ações a US$ 100, vende 4 a US$ 110 e a cotação vai a US$ 130, com dólar a 5,00
- **THEN** o ponto da venda vale R$ 200 e o ponto da cotação vale R$ 1.100

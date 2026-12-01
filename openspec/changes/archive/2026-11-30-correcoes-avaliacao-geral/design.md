## Decisões

1. **Guarda única no `registrar`.** Todas as operações avulsas passam por ali, então uma checagem do tipo fecha a brecha para qualquer cliente (API, Postman, front). O enum continua com os 4 tipos, porque as transferências usam os mesmos registros.
2. **Trava pessimista na carteira, e não `@Version`.** Saldo e posição são derivados do histórico, não de colunas da carteira, então um controle de versão na `Carteira` não perceberia o conflito. Travar a linha da carteira serializa só as operações do mesmo usuário; carteiras diferentes não se bloqueiam. Funciona igual no H2 e no PostgreSQL.
3. **Câmbio do rendimento.** O realizado usa o câmbio gravado na venda (o mesmo que o dashboard já usa no card "Lucro/Prejuízo realizado"). Para o não realizado, como não existe histórico de câmbio, a série usa o câmbio da operação mais recente do grupo até aquele ponto. Fica marcado com `ponytail:` no código.
4. **`fill: backwards` na função compartilhada.** O defeito estava no `reveal()`, usado por todo elemento com `data-motion`. Corrigir ali cobre o menu e qualquer outro elemento cujo `transform` venha do CSS. O `entrarEmCascata` do dashboard já usava `backwards`.

## STRIDE

| Ameaça | Análise |
|---|---|
| Spoofing | Não se aplica. |
| Tampering | Corrigido: um usuário não fabrica mais posição nem saldo com lançamentos de transferência avulsos, e requisições simultâneas não driblam a checagem de saldo. |
| Repudiation | Cada operação continua registrada com data, tipo e status no histórico. |
| Information disclosure | Não se aplica. |
| Denial of service | A trava é por carteira e dura uma transação curta; a corrida que antes estourava como erro 500 agora vira 422 ou é atendida em fila. |
| Elevation of privilege | Não se aplica. |

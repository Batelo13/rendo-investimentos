## ADDED Requirements

### Requirement: Diálogos do admin mostram o nome da conta como texto
Os diálogos de confirmação do painel admin SHALL exibir o nome da conta como texto literal, nunca interpretado como HTML, porque o nome é escolhido livremente no cadastro público.

#### Scenario: Nome com marcação
- **WHEN** o admin abre "Tornar admin" ou "Senha" para a conta de nome `<b>Mal</b>`
- **THEN** o título do diálogo mostra o texto `<b>Mal</b>` literalmente, sem elemento `<b>` criado

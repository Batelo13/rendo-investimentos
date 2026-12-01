## ADDED Requirements

### Requirement: Caminho de volta para a página inicial
A página de login SHALL mostrar um link "Voltar ao início" para `/`, visível tanto no lado de entrar quanto no de criar conta, e funcionando sem JavaScript.

#### Scenario: Visitante volta do login para a home
- **WHEN** o visitante está em `/login` e aciona "Voltar ao início"
- **THEN** ele é levado para a página inicial `/`

#### Scenario: Link visível no cadastro
- **WHEN** o visitante troca para o lado "Criar conta"
- **THEN** o link "Voltar ao início" continua visível

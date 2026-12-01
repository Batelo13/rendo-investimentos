## ADDED Requirements

### Requirement: Animação de entrada devolve o controle ao CSS
A animação de entrada dos elementos com `data-motion` SHALL deixar de afetar o elemento ao terminar, para que estados controlados por CSS (como o menu lateral do celular aberto ou fechado) continuem funcionando.

#### Scenario: Menu do celular fecha ao navegar
- **WHEN** no celular o usuário abre o menu e escolhe outra seção
- **THEN** o menu sai da tela, inclusive nas aberturas seguintes

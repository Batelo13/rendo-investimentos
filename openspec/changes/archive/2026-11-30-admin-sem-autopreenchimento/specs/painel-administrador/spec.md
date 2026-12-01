## ADDED Requirements

### Requirement: Formulário de criar conta sem preenchimento automático
Os campos do formulário "Criar conta" do painel admin SHALL começar somente leitura, para o gerenciador de senhas do navegador não preenchê-los com o login do próprio admin, e SHALL ficar editáveis no primeiro foco, por mouse ou teclado.

#### Scenario: Tela abre sem campo preenchido
- **WHEN** o admin abre a tela de Administração
- **THEN** os campos Nome, E-mail, CPF e Senha inicial estão vazios, somente leitura e sem foco

#### Scenario: Admin digita normalmente
- **WHEN** o admin clica ou chega com Tab em um dos campos e digita
- **THEN** o campo aceita o texto desde a primeira tecla

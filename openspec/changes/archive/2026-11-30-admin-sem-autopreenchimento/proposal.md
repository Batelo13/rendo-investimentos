## Por quê

Na tela de Administração, um campo do formulário "Criar conta" aparece com a barrinha de digitação piscando sem a pessoa clicar. O formulário tem email e senha, e o gerenciador de senhas do Chrome o trata como login: preenche com os dados do próprio admin, ignorando `autocomplete="off"`. Isso também é um risco, porque o admin pode criar uma conta nova com a própria senha sem perceber.

## O que muda

- Os campos Nome, E-mail, CPF e Senha inicial nascem somente leitura (o Chrome não preenche campo somente leitura).
- Ficam editáveis no primeiro foco (clique, toque ou Tab), antes da primeira tecla.
- Depois de criar a conta, o formulário volta a ficar somente leitura.
- O `<form>` também ganha `autocomplete="off"`.

## Impacto

Só front-end: `dashboard.html`, `dashboard.js` e `entrega_regression.py`. Nenhum endpoint e nenhuma mudança no banco.

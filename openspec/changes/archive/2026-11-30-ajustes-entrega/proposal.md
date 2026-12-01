## Por quê

Ajustes para a entrega final:

- A tela de login não tem caminho de volta para a página inicial (landing). Quem chega ao login por engano, ou desiste de entrar, fica preso nele.
- A revisão de segurança achou injeção de HTML nos diálogos do painel admin. O nome da conta, escolhido por qualquer pessoa no cadastro público, vai para o `title` do SweetAlert2, que é inserido como HTML. A CSP restrita impede a execução de script, mas a marcação aparece (imagem externa, link falso).

## O que muda

- **Login:** link "Voltar ao início" no topo da página, visível nos dois lados (entrar e criar conta), levando a `/`.
- **Painel admin:** os diálogos "Tornar admin/usuário" e "Nova senha de ..." usam `titleText`, que mostra o nome como texto.

## Impacto

Só front-end: `login.html`, `login.css`, `dashboard.js` e os testes Playwright. Nenhum endpoint e nenhuma mudança no banco.

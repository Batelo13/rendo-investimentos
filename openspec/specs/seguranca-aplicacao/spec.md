# seguranca-aplicacao Specification

## Purpose
TBD - created by archiving change endurecimento-seguranca. Update Purpose after archive.
## Requirements
### Requirement: Acesso a dados de usuario restrito ao dono ou ADMIN
O sistema SHALL devolver os dados de um usuario por id somente ao proprio usuario autenticado ou a
um usuario com papel ADMIN.

#### Scenario: Usuario consulta o proprio registro
- **WHEN** um usuario autenticado consulta o proprio registro pelo id
- **THEN** o sistema responde 200 com os dados do usuario

#### Scenario: Usuario consulta registro de outro usuario
- **WHEN** um usuario autenticado sem papel ADMIN consulta o registro de outro usuario pelo id
- **THEN** o sistema responde 403 e nao devolve nenhum dado do outro usuario

#### Scenario: Administrador consulta registro de outro usuario
- **WHEN** um usuario ADMIN consulta o registro de outro usuario pelo id
- **THEN** o sistema responde 200 com os dados do usuario consultado

### Requirement: Limites de entrada no cadastro
O sistema SHALL rejeitar o cadastro com 400 e mensagem de validacao quando a senha exceder 72 bytes
em UTF-8 ou o nome exceder 120 caracteres, sem erro interno.

#### Scenario: Senha acima de 72 bytes
- **WHEN** o cadastro envia uma senha com mais de 72 bytes em UTF-8
- **THEN** o sistema responde 400 com a mensagem de validacao da senha e nenhum usuario e criado

#### Scenario: Nome acima de 120 caracteres
- **WHEN** o cadastro envia um nome com mais de 120 caracteres
- **THEN** o sistema responde 400 com a mensagem de validacao do nome e nenhum usuario e criado

### Requirement: Erros de integracao externa preservam o status
O sistema SHALL responder 503 com a mensagem de circuito aberto somente quando o circuito da
integracao estiver aberto; um recurso inexistente na fonte externa SHALL responder 404 com a
mensagem de nao encontrado.

#### Scenario: CEP inexistente com circuito fechado
- **WHEN** a consulta de CEP recebe da fonte externa a indicacao de CEP inexistente
- **THEN** o sistema responde 404 com a mensagem de CEP nao encontrado, e nao 503

### Requirement: Codigo de verificacao fora do log
O sistema SHALL NOT registrar em log o codigo de verificacao de email, exceto quando o registro de
codigo estiver explicitamente habilitado (padrao apenas no ambiente de desenvolvimento), e SHALL
mascarar o endereco de email nas mensagens de log.

#### Scenario: Envio desligado sem registro de codigo habilitado
- **WHEN** um codigo de verificacao e gerado com envio de email desligado e registro de codigo desabilitado
- **THEN** o log nao contem o codigo nem o endereco de email completo

### Requirement: Cabecalhos de seguranca e cookie de sessao
O sistema SHALL enviar em toda resposta os cabecalhos `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Resource-Policy: same-origin`,
`Permissions-Policy` negando camera, microfone e geolocalizacao, e uma `Content-Security-Policy`
com `object-src 'none'`, `base-uri 'self'` e `frame-ancestors 'self'`; o cookie de sessao SHALL
ser `HttpOnly` e `SameSite=Lax`.

#### Scenario: Pagina publica com cabecalhos de seguranca
- **WHEN** um visitante sem sessao acessa a pagina inicial
- **THEN** a resposta contem todos os cabecalhos de seguranca listados

### Requirement: Status correto para recurso inexistente
O sistema SHALL responder 404 a um pedido sem sessão de arquivo estático público inexistente, e SHALL continuar respondendo 401 a um pedido sem sessão de qualquer rota protegida, exista ela ou não.

#### Scenario: Arquivo estatico publico inexistente
- **WHEN** um visitante sem sessão pede `GET /css/nao-existe.css`
- **THEN** o sistema responde 404

#### Scenario: Rota protegida inexistente continua exigindo login
- **WHEN** um visitante sem sessão pede uma rota protegida que não existe
- **THEN** o sistema responde 401, sem revelar se a rota existe

### Requirement: Politica de conteudo restrita nas paginas
As páginas da aplicação SHALL responder com uma política de segurança de conteúdo que só permite scripts da própria origem, sem script inline nem `eval`, e que restringe o envio de formulários à própria origem. As páginas SHALL NOT conter script inline nem atributos de evento inline.

#### Scenario: Pagina publica com politica restrita
- **WHEN** um visitante pede `GET /`
- **THEN** o sistema responde 200 com uma política de conteúdo que tem `default-src 'self'`, `script-src 'self'` sem `'unsafe-inline'` e `form-action 'self'`, além de `Cross-Origin-Opener-Policy: same-origin`

#### Scenario: Tema aplicado antes do primeiro paint sem script inline
- **WHEN** qualquer página é carregada com o tema claro salvo
- **THEN** o tema é aplicado por um script da própria origem carregado antes das folhas de estilo, sem violação da política de conteúdo

### Requirement: Dados de cadastro nunca na URL
Os formulários de cadastro e de verificação de email SHALL usar o método POST com token CSRF, mesmo quando enviados sem JavaScript.

#### Scenario: Envio sem JavaScript
- **WHEN** o formulário de cadastro é enviado sem o JavaScript da página
- **THEN** nome, email, CPF e senha não aparecem na URL; a requisição é POST e o sistema responde com erro 4xx sem criar conta

### Requirement: DAST reproduzivel
O projeto SHALL ter um comando de DAST que executa o ZAP baseline contra uma instância descartável e SHALL reprovar (código de saída 1) se surgir um alerta não triado ou se o scan não puder rodar.

#### Scenario: Scan sem alertas novos
- **WHEN** o comando de DAST roda com Docker disponível
- **THEN** ele termina com 0 e registra relatório HTML e JSON, com cada alerta aceito justificado no arquivo de regras

### Requirement: Limite de tentativas de login
O login por formulário SHALL bloquear por 15 minutos um par IP+email depois de 5 falhas seguidas, e um IP depois de 20 falhas em quaisquer emails. Durante o bloqueio, a senha SHALL NOT ser verificada, e o sistema SHALL redirecionar (302) para `/login?erro=muitas-tentativas`. Um login bem-sucedido SHALL zerar as falhas do par.

#### Scenario: Bloqueio apos 5 falhas seguidas
- **WHEN** o mesmo IP erra a senha de um email 5 vezes e tenta de novo com a senha certa
- **THEN** o sistema responde 302 para `/login?erro=muitas-tentativas`, e a tela de login mostra "Muitas tentativas de login"

#### Scenario: Bloqueio nao afeta o dono da conta em outro IP
- **WHEN** um IP bloqueado para um email existe e o dono entra de outro IP com a senha certa
- **THEN** o sistema autentica e redireciona para `/dashboard`

#### Scenario: Login certo zera as falhas
- **WHEN** o usuário erra 4 vezes, acerta e depois erra mais 4 vezes
- **THEN** o login certo seguinte é aceito

#### Scenario: Muitas falhas de um IP em emails diferentes
- **WHEN** um IP acumula 20 falhas em emails diferentes
- **THEN** qualquer login desse IP responde 302 para `/login?erro=muitas-tentativas` até a janela expirar

#### Scenario: Bloqueio expira depois da janela
- **WHEN** passam 15 minutos desde a primeira falha da janela
- **THEN** o par volta a poder tentar

### Requirement: Portao de seguranca recorrente
O repositório SHALL executar semanalmente, e sob demanda, o portão de segurança e o DAST com os mesmos scripts usados localmente, e SHALL marcar a execução como falha quando qualquer um deles reprovar.

#### Scenario: Execucao semanal
- **WHEN** chega a segunda-feira às 06:00 (Brasília)
- **THEN** o gate e o DAST rodam e publicam os relatórios como artefato da execução

#### Scenario: Camada reprovada
- **WHEN** qualquer camada do gate ou o DAST reprova
- **THEN** o job termina com falha e o relatório fica disponível para triagem

### Requirement: Senha forte no cadastro
O cadastro SHALL exigir senha com no mínimo 8 caracteres, pelo menos uma letra maiúscula e pelo menos uma minúscula. Fora disso, responde 400 com a mensagem de validação da senha e nenhum usuário é criado.

#### Scenario: Senha sem maiúscula
- **WHEN** o cadastro envia a senha "senha1234"
- **THEN** o sistema responde 400 com a mensagem "Senha deve ter letra maiuscula e minuscula" e nenhum usuário é criado

#### Scenario: Senha com 7 caracteres
- **WHEN** o cadastro envia a senha "Senha12"
- **THEN** o sistema responde 400 com a mensagem de tamanho mínimo da senha

#### Scenario: Senha válida no limite
- **WHEN** o cadastro envia a senha "Senha123" (8 caracteres, maiúscula e minúscula)
- **THEN** a conta é criada (202)

### Requirement: Login por token JWT
O sistema SHALL emitir em `POST /api/auth/login` (público, JSON `{email, senha}`) um token assinado com validade configurável e responder `{token, tipo: "Bearer", expiresIn}`. Toda rota protegida SHALL aceitar `Authorization: Bearer <token>` sem criar sessão. Credencial inválida, conta bloqueada ou e-mail não verificado respondem 401 no formato de erro JSON. Excesso de tentativas responde 429.

#### Scenario: Credenciais válidas
- **WHEN** um usuário ativo e verificado faz login com email e senha corretos
- **THEN** recebe 200 com um token, `tipo` "Bearer" e `expiresIn` em segundos

#### Scenario: Senha errada
- **WHEN** o login JWT recebe a senha errada
- **THEN** o sistema responde 401 e não emite token

#### Scenario: Rota protegida sem token
- **WHEN** uma rota protegida é chamada sem sessão e sem token
- **THEN** o sistema responde 401

#### Scenario: Token adulterado ou expirado
- **WHEN** a requisição traz um token com a assinatura alterada ou já expirado
- **THEN** o sistema responde 401

#### Scenario: Token válido
- **WHEN** a requisição traz um token válido
- **THEN** a rota responde 200, e `GET /api/auth/me` devolve o email e os papéis do token

#### Scenario: Muitas tentativas
- **WHEN** o mesmo IP erra a senha de um email 5 vezes no login JWT
- **THEN** a tentativa seguinte responde 429 sem checar a senha

### Requirement: Controle de acesso por papel
As operações administrativas (listar usuários, estatísticas, bloquear ou desbloquear, ver ou reconstruir a carteira de outro usuário, cancelar operação) SHALL exigir o papel ADMIN, com sessão ou token. Um USER autenticado recebe 403, e um visitante sem autenticação recebe 401.

#### Scenario: USER com token tenta área de admin
- **WHEN** um USER com token válido chama `GET /usuarios`
- **THEN** o sistema responde 403

#### Scenario: ADMIN com token
- **WHEN** um ADMIN com token válido chama `GET /usuarios`
- **THEN** o sistema responde 200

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


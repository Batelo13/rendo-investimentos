## Decisões

1. **Somente leitura até o foco.** É a única barreira que o Chrome respeita de forma consistente para formulários com email e senha. O `autocomplete="new-password"` impede só o preenchimento da senha, não o do email.
2. **Liberar no `focusin` do formulário.** Um único listener cobre os quatro campos, o mouse e o teclado. O `readonly` sai antes de qualquer tecla, então nada do que se digita é perdido.
3. **O filtro da tabela fica de fora:** ele não tem campo de senha e o Chrome não o preenche.

## STRIDE

| Ameaça | Análise |
|---|---|
| Spoofing | Não se aplica. |
| Tampering | Os dados enviados continuam validados no servidor (`UsuarioAdminRequestDTO`). |
| Repudiation | Não se aplica. |
| Information disclosure | Corrigido: a senha salva do admin não é mais copiada para o formulário de uma conta nova. |
| Denial of service | Não se aplica. |
| Elevation of privilege | Não muda: `POST /usuarios/admin` continua só para ADMIN. |

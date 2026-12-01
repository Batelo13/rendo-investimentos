## Decisões

1. **Link fora dos dois formulários.** O link fica no `<main>`, antes do contêiner que desliza. Assim ele aparece no login e no cadastro sem duplicar marcação nem depender do JS. É um `<a href="/">` comum, funciona sem JavaScript.
2. **`titleText` em vez de escapar à mão.** O SweetAlert2 já tem o parâmetro que grava como texto (`textContent`). Usar `esc()` também resolveria, mas `titleText` deixa claro que ali nunca entra HTML.

## STRIDE

| Ameaça | Análise |
|---|---|
| Spoofing | Corrigido: o nome da conta não consegue mais desenhar link ou formulário falso dentro do diálogo do admin. |
| Tampering | Nada novo é enviado ao servidor. |
| Repudiation | Não se aplica. |
| Information disclosure | Corrigido: sem `<img>` injetada, o atacante não recebe aviso (beacon) quando o admin abre o diálogo. O link para `/` não expõe dados. |
| Denial of service | Não se aplica. |
| Elevation of privilege | Defesa em camadas: mesmo se a CSP fosse afrouxada, o nome não vira script na sessão do admin. |

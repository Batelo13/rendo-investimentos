"""Regressao da change ajustes-entrega.

1. login_tem_link_para_home: "Voltar ao inicio" visivel nos dois lados e leva a "/".
2. admin_dialogo_nome_como_texto: nome com marcacao aparece como texto no
   dialogo do admin (sem elemento criado).
3. admin_criar_conta_sem_autopreenchimento: campos do "Criar conta" readonly
   ate o foco (Chrome nao preenche) e digitaveis por mouse e Tab.

Rode contra uma instancia descartavel (H2 em memoria), nunca contra dados reais:
  java -jar <jar> --server.port=8081 "--spring.datasource.url=jdbc:h2:mem:e2e;DB_CLOSE_DELAY=-1" \
    --spring.jpa.hibernate.ddl-auto=create-drop --app.mail.enabled=false \
    --app.mail.log-codigo=true --app.admin.emails=chefe@teste.com > app.log
  RENDO_URL=http://localhost:8081 RENDO_LOG=app.log python src/test/playwright/entrega_regression.py
"""

import os
import re
import time

from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("RENDO_URL", "http://localhost:8081")
LOG = os.environ.get("RENDO_LOG", "app.log")
ADMIN = "chefe@teste.com"
SENHA = "Senha123"
NOME_MAL = "<b>Mal</b>"


def cpf_valido(base9: str) -> str:
    digitos = [int(c) for c in base9]
    for tamanho in (9, 10):
        soma = sum(d * p for d, p in zip(digitos, range(tamanho + 1, 1, -1)))
        resto = soma * 10 % 11
        digitos.append(0 if resto == 10 else resto)
    return "".join(map(str, digitos))


def codigo_do_log() -> str:
    for _ in range(20):
        with open(LOG, encoding="utf-8", errors="ignore") as arquivo:
            achados = re.findall(r"c\*\*\*@teste\.com.*Codigo: (\d{6})", arquivo.read())
        if achados:
            return achados[-1]
        time.sleep(0.5)
    raise AssertionError("codigo de verificacao nao apareceu no log")


def login_tem_link_para_home(browser) -> None:
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.goto(f"{BASE_URL}/login")
    link = page.get_by_role("link", name="Voltar ao início")
    assert link.is_visible()
    page.locator("#btn-cadastro").click()
    page.wait_for_timeout(900)
    assert link.is_visible(), "link sumiu no lado de criar conta"
    link.click()
    page.wait_for_url(f"{BASE_URL}/")
    page.close()

    celular = browser.new_page(viewport={"width": 390, "height": 844})
    celular.goto(f"{BASE_URL}/login")
    caixa_link = celular.get_by_role("link", name="Voltar ao início").bounding_box()
    caixa_card = celular.locator("#container").bounding_box()
    assert caixa_link["y"] + caixa_link["height"] <= caixa_card["y"], "link cobre o cartao no celular"
    celular.close()
    print("login_tem_link_para_home: PASS")


def admin_dialogo_nome_como_texto(browser) -> None:
    contexto = browser.new_context(viewport={"width": 1440, "height": 900})
    page = contexto.new_page()
    page.goto(f"{BASE_URL}/login")
    csrf = {page.locator('meta[name="_csrf_header"]').get_attribute("content"):
            page.locator('meta[name="_csrf"]').get_attribute("content")}

    # Admin: cadastro publico com email de ADMIN_EMAILS + verificacao pelo log.
    r = contexto.request.post(f"{BASE_URL}/usuarios", headers=csrf, data={
        "nome": "Chefe", "email": ADMIN, "cpf": cpf_valido("529982247"), "senha": SENHA})
    assert r.status == 202, r.text()
    r = contexto.request.post(f"{BASE_URL}/usuarios/verificar-email", headers=csrf,
                              data={"email": ADMIN, "codigo": codigo_do_log()})
    assert r.ok, r.text()

    # Conta-alvo com marcacao no nome, criada pela API com o token do admin.
    token = contexto.request.post(f"{BASE_URL}/api/auth/login",
                                  data={"email": ADMIN, "senha": SENHA}).json()["token"]
    r = contexto.request.post(f"{BASE_URL}/usuarios/admin", headers={"Authorization": f"Bearer {token}"},
                              data={"nome": NOME_MAL, "email": "mal@teste.com",
                                    "cpf": cpf_valido("111444777"), "senha": SENHA, "role": "USER"})
    assert r.status == 201, r.text()

    page.fill('input[name="username"]', ADMIN)
    page.fill('input[name="password"]', SENHA)
    page.locator(".sign-in button[type=submit]").click()
    page.wait_for_url(f"{BASE_URL}/dashboard")
    page.locator('.nav-item[data-view="admin"]').click()
    linha = page.locator("#tableUsuarios tbody tr", has_text=NOME_MAL)

    for acao, esperado in (("papel", f"Tornar {NOME_MAL} administrador?"), ("senha", f"Nova senha de {NOME_MAL}")):
        linha.locator(f'[data-adm-acao="{acao}"]').click()
        titulo = page.locator(".swal2-title")
        titulo.wait_for()
        assert titulo.text_content() == esperado, titulo.text_content()
        assert titulo.locator("b").count() == 0, "nome virou HTML no dialogo"
        page.keyboard.press("Escape")
        titulo.wait_for(state="hidden")
    print("admin_dialogo_nome_como_texto: PASS")

    admin_criar_conta_sem_autopreenchimento(page)
    contexto.close()
    menu_celular_fecha_ao_navegar(browser)


def menu_celular_fecha_ao_navegar(browser) -> None:
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.goto(f"{BASE_URL}/login")
    page.fill('input[name="username"]', ADMIN)
    page.fill('input[name="password"]', SENHA)
    page.locator(".sign-in button[type=submit]").click()
    page.wait_for_url(f"{BASE_URL}/dashboard")
    menu = page.locator("#sidebar")
    for view in ("acoes", "operacoes"):
        page.locator("#menuToggle").click()
        page.wait_for_timeout(700)
        assert menu.bounding_box()["x"] >= 0, "menu nao abriu"
        page.locator(f'.nav-item[data-view="{view}"]').click()
        page.wait_for_timeout(700)
        caixa = menu.bounding_box()
        assert caixa["x"] + caixa["width"] <= 0, f"menu continuou aberto apos ir para {view}: {caixa}"
    page.close()
    print("menu_celular_fecha_ao_navegar: PASS")


def admin_criar_conta_sem_autopreenchimento(page) -> None:
    form = page.locator("#formNovaConta")
    campos = ("nome", "email", "cpf", "senha")
    assert form.get_attribute("autocomplete") == "off"
    for nome in campos:
        assert form.locator(f'input[name="{nome}"]').get_attribute("readonly") is not None, nome
    assert page.evaluate("() => !document.activeElement.closest('#formNovaConta')"), "campo com foco ao abrir"

    form.locator('input[name="nome"]').click()
    page.keyboard.type("Ana Nova")
    page.keyboard.press("Tab")
    page.keyboard.type("ana@teste.com")
    page.keyboard.press("Tab")
    page.keyboard.type(cpf_valido("390533447"))
    page.keyboard.press("Tab")
    page.keyboard.type(SENHA)
    assert form.locator('input[name="nome"]').input_value() == "Ana Nova"
    assert form.locator('input[name="email"]').input_value() == "ana@teste.com", "Tab nao liberou o email"
    assert form.locator('input[name="senha"]').input_value() == SENHA

    form.locator("#btnNovaConta").click()
    page.locator("#tableUsuarios tbody tr", has_text="ana@teste.com").wait_for()
    for nome in campos:
        campo = form.locator(f'input[name="{nome}"]')
        assert campo.input_value() == "" and campo.get_attribute("readonly") is not None, nome
    print("admin_criar_conta_sem_autopreenchimento: PASS")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        navegador = playwright.chromium.launch(headless=True)
        login_tem_link_para_home(navegador)
        admin_dialogo_nome_como_texto(navegador)
        navegador.close()
    print("entrega regression: PASS")

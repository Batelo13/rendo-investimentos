"""Cobertura do frontend (npm run test:coverage).

Sobe uma instancia descartavel do jar ja gerado pelo `mvnw verify` (porta 8081,
H2 em memoria, sem email), roda os testes Playwright com a cobertura de JS do
Chromium ligada (CDP Profiler) e grava o resultado bruto do V8 em coverage/.v8.
Em seguida o c8 (script npm) converte isso em coverage/index.html.

Nao toca no banco ./data nem na instancia da porta 8080.
"""

import glob
import json
import os
import runpy
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import Browser, BrowserContext, Page

RAIZ = Path(__file__).resolve().parents[3]
JS_DIR = RAIZ / "src" / "main" / "resources" / "static" / "js"
SAIDA = RAIZ / "coverage" / ".v8"
PORTA = os.environ.get("RENDO_COVERAGE_PORT", "8081")
BASE_URL = f"http://localhost:{PORTA}"
TESTES = ["landing_regression.py", "auth_focus_regression.py", "entrega_regression.py"]

_paginas: list = []
_lotes: list = []


def _coletar(alvo=None) -> None:
    """Le (e zera) a cobertura das paginas ainda abertas; so os /js/ do app."""
    for page, cdp in list(_paginas):
        if alvo is not None and page not in alvo:
            continue
        if not page.is_closed():
            try:
                resultado = cdp.send("Profiler.takePreciseCoverage")["result"]
            except Exception:
                resultado = []
            for script in resultado:
                url = script["url"].split("?")[0]
                if url.startswith(BASE_URL + "/js/"):
                    arquivo = JS_DIR / url[len(BASE_URL + "/js/"):]
                    if arquivo.exists():
                        script["url"] = arquivo.as_uri()
                        _lotes.append(script)
        _paginas.remove((page, cdp))


def _instrumentar(page: Page) -> Page:
    cdp = page.context.new_cdp_session(page)
    cdp.send("Profiler.enable")
    cdp.send("Profiler.startPreciseCoverage", {"callCount": True, "detailed": True})
    _paginas.append((page, cdp))
    return page


def _ligar_cobertura() -> None:
    novo_ctx, novo_br = BrowserContext.new_page, Browser.new_page
    BrowserContext.new_page = lambda self, *a, **k: _instrumentar(novo_ctx(self, *a, **k))
    Browser.new_page = lambda self, *a, **k: _instrumentar(novo_br(self, *a, **k))

    fechar_pg, fechar_ctx, fechar_br = Page.close, BrowserContext.close, Browser.close

    def page_close(self, *a, **k):
        _coletar([self])
        return fechar_pg(self, *a, **k)

    def ctx_close(self, *a, **k):
        _coletar(self.pages)
        return fechar_ctx(self, *a, **k)

    def br_close(self, *a, **k):
        _coletar()
        return fechar_br(self, *a, **k)

    Page.close, BrowserContext.close, Browser.close = page_close, ctx_close, br_close


def _subir_app(log: Path) -> subprocess.Popen:
    jars = [j for j in glob.glob(str(RAIZ / "target" / "*.jar")) if not j.endswith(".original")]
    if not jars:
        sys.exit("Jar nao encontrado em target/. Rode antes: mvnw.cmd clean verify")
    processo = subprocess.Popen(
        ["java", "-jar", jars[0], f"--server.port={PORTA}",
         "--spring.datasource.url=jdbc:h2:mem:cobertura-front;DB_CLOSE_DELAY=-1",
         "--spring.jpa.hibernate.ddl-auto=create-drop", "--spring.jpa.show-sql=false",
         "--app.mail.enabled=false", "--app.mail.log-codigo=true",
         "--app.admin.emails=chefe@teste.com"],
        cwd=RAIZ, stdout=log.open("w", encoding="utf-8"), stderr=subprocess.STDOUT)
    for _ in range(180):
        try:
            urllib.request.urlopen(BASE_URL + "/", timeout=2)
            return processo
        except Exception:
            if processo.poll() is not None:
                sys.exit(f"A aplicacao nao subiu; veja {log}")
            time.sleep(1)
    processo.kill()
    sys.exit(f"A aplicacao nao respondeu em {BASE_URL}; veja {log}")


def main() -> int:
    SAIDA.mkdir(parents=True, exist_ok=True)
    for antigo in SAIDA.glob("*.json"):
        antigo.unlink()
    log = RAIZ / "coverage" / "app-cobertura.log"
    os.environ.update(RENDO_URL=BASE_URL, RENDO_LOG=str(log))

    _ligar_cobertura()
    print(f"Subindo instancia descartavel em {BASE_URL} ...", flush=True)
    app = _subir_app(log)
    falhas = []
    try:
        for teste in TESTES:
            print(f"\n== {teste}", flush=True)
            try:
                runpy.run_path(str(Path(__file__).with_name(teste)), run_name="__main__")
            except SystemExit as saida:
                if saida.code not in (None, 0):
                    falhas.append(teste)
            except Exception as erro:  # noqa: BLE001 -- relata e segue para os outros testes
                print(f"FALHOU: {erro!r}", flush=True)
                falhas.append(teste)
            _coletar()
    finally:
        app.terminate()
        app.wait(timeout=30)

    (SAIDA / "coverage-front.json").write_text(json.dumps({"result": _lotes}), encoding="utf-8")
    print(f"\nTestes do frontend: {len(TESTES) - len(falhas)} de {len(TESTES)} suites passaram")
    if falhas:
        print("Falharam: " + ", ".join(falhas))
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())

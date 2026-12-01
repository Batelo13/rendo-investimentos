const container = document.getElementById('container');
const btnCadastro = document.getElementById('btn-cadastro');
const btnLogin = document.getElementById('btn-login');
const signUp = container.querySelector('.sign-up');
const signIn = container.querySelector('.sign-in');
const toggle = container.querySelector('.toggle');
const toggleContainer = container.querySelector('.toggle-container');
const toggleLeft = container.querySelector('.toggle-left');
const toggleRight = container.querySelector('.toggle-right');
const loadingOverlay = document.getElementById('loadingOverlay');
const authParams = new URLSearchParams(window.location.search);

const onlyDigits = (s) => (s || '').replace(/\D/g, '');

const csrfToken = document.querySelector('meta[name="_csrf"]')?.content;
const csrfHeader = document.querySelector('meta[name="_csrf_header"]')?.content;

let authTransitionVersion = 0;
let authTransitionTimer = null;
let authTransitionHandler = null;
let authFocusFrame = null;
const AUTH_TRANSITION_FALLBACK_MARGIN_MS = 250;

function definirDisponibilidadeAuth(elemento, disponivel) {
    elemento.toggleAttribute('inert', !disponivel);
    elemento.setAttribute('aria-hidden', String(!disponivel));
}

function aplicarEstadoAuthEstavel(mostrarCadastro) {
    container.classList.toggle('active', mostrarCadastro);
    definirDisponibilidadeAuth(signIn, !mostrarCadastro);
    definirDisponibilidadeAuth(signUp, mostrarCadastro);
    definirDisponibilidadeAuth(toggleLeft, mostrarCadastro);
    definirDisponibilidadeAuth(toggleRight, !mostrarCadastro);
    delete container.dataset.authTransition;
}

function bloquearRegioesAuth() {
    [signIn, signUp, toggleLeft, toggleRight].forEach((elemento) => {
        definirDisponibilidadeAuth(elemento, false);
    });
    container.dataset.authTransition = 'true';
}

function milissegundos(valor) {
    const numero = Number.parseFloat(valor) || 0;
    return valor.trim().endsWith('ms') ? numero : numero * 1000;
}

function maiorTempo(duracoes, atrasos) {
    const listaDuracoes = duracoes.split(',').map(milissegundos);
    const listaAtrasos = atrasos.split(',').map(milissegundos);
    return listaDuracoes.reduce((maior, duracao, indice) => {
        const atraso = listaAtrasos[indice % listaAtrasos.length] || 0;
        return Math.max(maior, duracao + atraso);
    }, 0);
}

function duracaoMovimentoAuth() {
    return [signIn, signUp, toggleContainer, toggle].reduce((maior, elemento) => {
        const estilo = getComputedStyle(elemento);
        const transicao = maiorTempo(estilo.transitionDuration, estilo.transitionDelay);
        const animacao = maiorTempo(estilo.animationDuration, estilo.animationDelay);
        return Math.max(maior, transicao, animacao);
    }, 0);
}

function cancelarConclusaoAuth() {
    authTransitionVersion += 1;
    if (authFocusFrame !== null) {
        cancelAnimationFrame(authFocusFrame);
        authFocusFrame = null;
    }
    if (authTransitionTimer !== null) {
        clearTimeout(authTransitionTimer);
        authTransitionTimer = null;
    }
    if (authTransitionHandler) {
        toggle.removeEventListener('transitionend', authTransitionHandler);
        authTransitionHandler = null;
    }
}

function focoLogicoAuth(mostrarCadastro) {
    if (!mostrarCadastro) return signIn.querySelector('input[name="username"]');
    const formulario = document.getElementById('verificacao-form').classList.contains('hidden')
        ? document.getElementById('cadastro-form')
        : document.getElementById('verificacao-form');
    return formulario.querySelector('input:not([type="hidden"]):not([disabled])');
}

function agendarFocoLogicoAuth(mostrarCadastro) {
    const versao = authTransitionVersion;
    authFocusFrame = requestAnimationFrame(() => {
        authFocusFrame = requestAnimationFrame(() => {
            authFocusFrame = null;
            if (versao === authTransitionVersion) {
                focoLogicoAuth(mostrarCadastro)?.focus({ preventScroll: true });
            }
        });
    });
}

function sincronizarEstadoAuth(mostrarCadastro, { moverFoco = false, animar = true } = {}) {
    const estadoMudou = container.classList.contains('active') !== mostrarCadastro;
    cancelarConclusaoAuth();
    const versao = authTransitionVersion;

    if (!animar || !estadoMudou) {
        aplicarEstadoAuthEstavel(mostrarCadastro);
        if (moverFoco) agendarFocoLogicoAuth(mostrarCadastro);
        return;
    }

    if (moverFoco) container.focus({ preventScroll: true });
    bloquearRegioesAuth();
    container.classList.toggle('active', mostrarCadastro);
    animarPainelAuth(mostrarCadastro);

    const concluir = () => {
        if (versao !== authTransitionVersion) return;
        cancelarConclusaoAuth();
        aplicarEstadoAuthEstavel(mostrarCadastro);
        if (moverFoco) agendarFocoLogicoAuth(mostrarCadastro);
    };

    const movimentoReduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const layoutSemSlide = window.matchMedia('(max-width: 700px)').matches;
    if (movimentoReduzido || layoutSemSlide) {
        concluir();
        return;
    }

    authTransitionHandler = (evento) => {
        if (evento.target === toggle && evento.propertyName === 'transform') concluir();
    };
    toggle.addEventListener('transitionend', authTransitionHandler);
    // Reserva para quando o transitionend nao vem (transicao cancelada). Com a
    // thread ocupada a transicao comeca atrasada: se ainda estiver rodando,
    // espera mais em vez de liberar o formulario no meio do slide.
    const reserva = () => {
        const emCurso = toggle.getAnimations().some(
            (animacao) => animacao.transitionProperty === 'transform' && animacao.playState === 'running');
        if (emCurso) {
            authTransitionTimer = setTimeout(reserva, AUTH_TRANSITION_FALLBACK_MARGIN_MS);
            return;
        }
        concluir();
    };
    authTransitionTimer = setTimeout(
        reserva,
        duracaoMovimentoAuth() + AUTH_TRANSITION_FALLBACK_MARGIN_MS,
    );
}

const cadastroViaSocial = authParams.get('criarConta') === '1';
sincronizarEstadoAuth(cadastroViaSocial, { animar: false });

btnCadastro.addEventListener('click', () => sincronizarEstadoAuth(true, { moverFoco: true }));
btnLogin.addEventListener('click', () => sincronizarEstadoAuth(false, { moverFoco: true }));

// Login (POST /login) e um form comum -- o proprio Spring Security processa.
// Cadastro (POST /usuarios) espera JSON no corpo (@RequestBody), entao um
// post de formulario nativo (application/x-www-form-urlencoded) nao seria
// aceito -- por isso via fetch aqui, unico lugar desta pagina que precisa de
// JavaScript de verdade.
const cadastroForm = document.getElementById('cadastro-form');
const cadastroMensagem = document.getElementById('cadastro-mensagem');
const loginMensagem = document.getElementById('login-mensagem');
const loginEmailInput = document.getElementById('login-email');
const verificacaoForm = document.getElementById('verificacao-form');
const verificacaoMensagem = document.getElementById('verificacao-mensagem');
const verificacaoSubtitulo = document.getElementById('verificacao-subtitulo');
const btnReenviarCodigo = document.getElementById('btn-reenviar-codigo');
let emailEmVerificacao = '';

cadastroForm.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    // Clique duplo mandava dois cadastros iguais ao mesmo tempo: trava o botao
    // ate a resposta chegar (o backend tambem responde 409 se isso escapar).
    const botao = cadastroForm.querySelector('button[type=submit]');
    if (botao.disabled) return;
    botao.disabled = true;
    cadastroMensagem.textContent = '';
    cadastroMensagem.className = 'form-mensagem';

    const dto = {
        nome: cadastroForm.nome.value,
        email: cadastroForm.email.value,
        cpf: onlyDigits(cadastroForm.cpf.value),
        senha: cadastroForm.senha.value,
    };

    try {
        const resposta = await fetch('/usuarios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', [csrfHeader]: csrfToken },
            body: JSON.stringify(dto),
        });

        if (resposta.ok) {
            emailEmVerificacao = dto.email;
            verificacaoSubtitulo.textContent = `Enviamos um código de 6 dígitos pra ${dto.email}`;
            verificacaoMensagem.textContent = '';
            verificacaoMensagem.className = 'form-mensagem';
            cadastroForm.classList.add('hidden');
            verificacaoForm.classList.remove('hidden');
            verificacaoForm.codigo.focus();
            return;
        }

        const erro = await resposta.json();
        cadastroMensagem.textContent = erro.message || 'Não foi possível criar a conta.';
        cadastroMensagem.classList.add('erro');
    } catch (falha) {
        cadastroMensagem.textContent = 'Não foi possível conectar ao servidor.';
        cadastroMensagem.classList.add('erro');
    } finally {
        botao.disabled = false;
    }
});

verificacaoForm.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    verificacaoMensagem.textContent = '';
    verificacaoMensagem.className = 'form-mensagem';

    try {
        const resposta = await fetch('/usuarios/verificar-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', [csrfHeader]: csrfToken },
            body: JSON.stringify({ email: emailEmVerificacao, codigo: onlyDigits(verificacaoForm.codigo.value) }),
        });

        const corpo = await resposta.json();

        if (resposta.ok) {
            loginEmailInput.value = emailEmVerificacao;
            loginMensagem.textContent = 'E-mail verificado! Faça login.';
            loginMensagem.className = 'form-mensagem sucesso';
            verificacaoForm.reset();
            verificacaoForm.classList.add('hidden');
            cadastroForm.classList.remove('hidden');
            cadastroForm.reset();
            sincronizarEstadoAuth(false, { moverFoco: true });
            return;
        }

        verificacaoMensagem.textContent = corpo.message || 'Não foi possível confirmar o código.';
        verificacaoMensagem.classList.add('erro');
    } catch (falha) {
        verificacaoMensagem.textContent = 'Não foi possível conectar ao servidor.';
        verificacaoMensagem.classList.add('erro');
    }
});

async function reenviarCodigo(email, elementoMensagem, botao) {
    if (!email) {
        elementoMensagem.textContent = 'Informe seu email pra reenviar o código.';
        elementoMensagem.className = 'form-mensagem erro';
        return;
    }

    botao.disabled = true;
    try {
        const resposta = await fetch('/usuarios/reenviar-codigo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', [csrfHeader]: csrfToken },
            body: JSON.stringify({ email }),
        });
        const corpo = await resposta.json();
        elementoMensagem.textContent = corpo.message;
        elementoMensagem.className = 'form-mensagem ' + (resposta.ok ? 'sucesso' : 'erro');
    } catch (falha) {
        elementoMensagem.textContent = 'Não foi possível conectar ao servidor.';
        elementoMensagem.className = 'form-mensagem erro';
    } finally {
        // Cooldown de reenvio no servidor e de 60s -- so evita cliques
        // repetidos acidentais, a regra de verdade continua no backend.
        setTimeout(() => { botao.disabled = false; }, 60000);
    }
}

btnReenviarCodigo.addEventListener('click', () => {
    reenviarCodigo(emailEmVerificacao, verificacaoMensagem, btnReenviarCodigo);
});

// Login social sem conta existente guarda o ultimo email tentado (ver
// listener de submit do form de login mais abaixo) pra permitir reenviar o
// código direto da tela de login quando o redirect ?erro=email-nao-verificado
// acontece (o form nativo nao preserva o valor digitado apos o redirect).
const btnReenviarDoLogin = document.getElementById('btn-reenviar-do-login');
if (btnReenviarDoLogin) {
    // Usa o #login-mensagem (paragrafo separado) como feedback, nunca o
    // <p> que contem o proprio botao -- sobrescrever o textContent dele
    // apagaria o botao do DOM.
    btnReenviarDoLogin.addEventListener('click', () => {
        const emailSalvo = localStorage.getItem('rendo-ultimo-login-email') || '';
        reenviarCodigo(emailSalvo, loginMensagem, btnReenviarDoLogin);
    });
}

// Login e um form nativo -- o browser navega pra fora da pagina ao submeter,
// entao nao ha "fim" client-side pra esconder o overlay de novo (ou a
// navegacao troca a pagina, ou o Spring Security recarrega o login com erro).
document.querySelector('.sign-in form').addEventListener('submit', (evento) => {
    try {
        localStorage.setItem('rendo-ultimo-login-email', evento.target.username.value || '');
    } catch (falha) { /* localStorage indisponivel (ex.: modo privado) -- reenvio na tela de login so nao tera o email pre-preenchido */ }
    loadingOverlay?.classList.remove('hidden');
});

// Validacao em tempo real -- so feedback visual (cor da borda), a validacao
// de verdade continua sendo a do backend. So mostra estado depois que o
// campo foi tocado, pra nao nascer "invalido" numa pagina recem-carregada.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validadores = {
    nome: (v) => v.trim().length >= 2,
    email: (v) => EMAIL_REGEX.test(v.trim()),
    cpf: (v) => onlyDigits(v).length === 11,
    // Mesma regra do backend: 8+ caracteres, com maiuscula e minuscula.
    senha: (v) => v.length >= 8 && /\p{Ll}/u.test(v) && /\p{Lu}/u.test(v),
};

function ligarValidacaoAoVivo(input, checar) {
    const grupo = input.closest('.input-group');
    if (!checar || !grupo) return;

    input.addEventListener('input', () => {
        const valido = checar(input.value);
        grupo.classList.toggle('valido', valido);
        grupo.classList.toggle('invalido', !valido);
    });
}

ligarValidacaoAoVivo(cadastroForm.nome, validadores.nome);
ligarValidacaoAoVivo(cadastroForm.email, validadores.email);
ligarValidacaoAoVivo(cadastroForm.cpf, validadores.cpf);
ligarValidacaoAoVivo(cadastroForm.senha, validadores.senha);
if (loginEmailInput) ligarValidacaoAoVivo(loginEmailInput, validadores.email);

// Login social sem conta existente: LoginSocialFailureHandler redireciona pra
// cá com ?criarConta=1&nome=...&email=... -- so pre-preenche o cadastro (CPF e
// senha continuam sendo digitados pelo usuario, nenhuma conta e criada aqui).
(function preencherCadastroViaSocial() {
    if (!cadastroViaSocial) return;

    if (authParams.get('nome')) cadastroForm.nome.value = authParams.get('nome');
    if (authParams.get('email')) cadastroForm.email.value = authParams.get('email');
    cadastroMensagem.textContent = 'Complete seu cadastro (CPF e senha) pra continuar.';
    cadastroMensagem.className = 'form-mensagem info';
})();

// Mostrar/ocultar senha -- so alterna o type do input irmao, nao interfere
// na validacao ao vivo (que escuta o evento 'input', nao 'click').
document.querySelectorAll('.input-toggle-senha').forEach((botao) => {
    botao.addEventListener('click', () => {
        const input = botao.closest('.input-group').querySelector('input');
        const mostrando = input.type === 'text';
        input.type = mostrando ? 'password' : 'text';
        botao.setAttribute('aria-label', mostrando ? 'Mostrar senha' : 'Ocultar senha');
    });
});

/* ---- Movimento do painel lateral (mesmo estilo do dashboard) ----
   Textos entram em cascata, numeros dos widgets contam a partir de zero e os
   graficos se desenham -- na primeira carga e a cada troca login/cadastro. */
const NUMERO_BR = /\d{1,3}(?:\.\d{3})*(?:,\d+)?/g;

function contarTextoAuth(no, duracao = 1100) {
    const original = no.textContent;
    if (!NUMERO_BR.test(original)) return;
    NUMERO_BR.lastIndex = 0;
    const inicio = performance.now();
    const passo = (agora) => {
        const k = Math.min((agora - inicio) / duracao, 1);
        const fator = 1 - (1 - k) ** 3;
        // Mesmo formato do original (milhar com ponto, mesmas casas decimais);
        // no ultimo quadro volta o texto original, identico.
        no.textContent = k < 1 ? original.replace(NUMERO_BR, (m) => {
            const casas = (m.split(',')[1] || '').length;
            const valor = Number(m.replace(/\./g, '').replace(',', '.')) * fator;
            return valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
        }) : original;
        if (k < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
}

function animarPainelAuth(mostrarCadastro) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const painel = document.querySelector(mostrarCadastro ? '.toggle-left' : '.toggle-right');
    if (!painel || typeof painel.animate !== 'function') return;

    painel.querySelectorAll('.toggle-hero h1, .toggle-hero p, .toggle-highlights li, .auth-widget')
        .forEach((el, i) => el.animate(
            [
                { opacity: 0, transform: 'translateY(14px)', filter: 'blur(6px)' },
                { opacity: 1, transform: 'none', filter: 'blur(0)' },
            ],
            { duration: 560, delay: 120 + i * 55, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }
        ));

    const caminhante = document.createTreeWalker(painel.querySelector('.auth-widgets') || painel, NodeFilter.SHOW_TEXT);
    while (caminhante.nextNode()) {
        const no = caminhante.currentNode;
        // ticker e "SSL 256-bit" tem digitos mas nao sao valores
        if (/^[A-Z]{4}\d$/.test(no.textContent.trim()) || no.parentElement.closest('.widget-ssl-badge')) continue;
        contarTextoAuth(no);
    }

    painel.querySelectorAll('.auth-widgets polyline').forEach((linha) => linha.animate(
        [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
        { duration: 1200, delay: 350, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }
    ));
    painel.querySelectorAll('.auth-widgets path').forEach((area) => area.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: 900, delay: 700, easing: 'ease-out', fill: 'backwards' }
    ));
}

window.addEventListener('rendo:page-ready',
    () => animarPainelAuth(container.classList.contains('active')), { once: true });

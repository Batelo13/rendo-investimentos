/* ====================================================================
   Rendo — Dashboard
   Estrutura (sidebar, views, modal, toasts) inspirada no projeto antigo do
   usuario (Carteira-de-Acao), adaptada ao modelo de dados deste projeto:
   posicao e por (acao, corretora) -- nao por acao sozinha -- e compra/venda
   passam pelo mesmo endpoint POST /operacoes (tipo diferencia), nao por
   /acoes/{id}/comprar|vender como no projeto antigo.
   ==================================================================== */

const $ = (s, ctx = document) => ctx.querySelector(s);
const $$ = (s, ctx = document) => [...ctx.querySelectorAll(s)];
const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const state = {
    saldo: null,
    posicoes: [],
    acoes: [],
    operacoes: [],
    operacoesPagina: { numero: 0, totalPages: 1 },
    corretoras: [],
    rendimento: [],
    periodoChart: "TUDO",
};

// Pontos do grafico no espaco do viewBox (preenchido a cada render), usado
// pelo tooltip on-hover pra achar o ponto mais proximo do mouse sem
// recalcular a projecao a cada movimento.
let pontosChartAtual = [];

/* ----------------------------- HTTP ------------------------------ */
const csrfToken = $('meta[name="_csrf"]')?.content;
const csrfHeader = $('meta[name="_csrf_header"]')?.content;

async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: { "Content-Type": "application/json", Accept: "application/json", [csrfHeader]: csrfToken },
        ...options,
    });

    let data = null;
    const text = await res.text();
    if (text) {
        try { data = JSON.parse(text); } catch { data = text; }
    }

    if (!res.ok) {
        const msg = (data && typeof data === "object" && data.message) || `Erro ${res.status} ao comunicar com o servidor.`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
    }
    return data;
}

/* --------------------------- Utils ------------------------------- */
const onlyDigits = (s) => (s || "").replace(/\D/g, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

function semanticColor(token) {
    return getComputedStyle(document.documentElement).getPropertyValue(token).trim();
}

function focusableElements(container) {
    return $$(FOCUSABLE_SELECTOR, container).filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true");
}

function canReceiveFocus(element) {
    if (!(element instanceof HTMLElement) || !element.isConnected || element.hasAttribute("disabled") || element.closest("[inert]")) return false;
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
}

function focusStableDashboardTarget(focusTarget) {
    const target = [focusTarget, $("#menuToggle")].find(canReceiveFocus);
    if (target) {
        target.focus();
        return;
    }

    const fallback = $("#viewTitle") || $(".main");
    if (!fallback) return;
    const hadTabindex = fallback.hasAttribute("tabindex");
    if (!hadTabindex) fallback.setAttribute("tabindex", "-1");
    fallback.focus();
    if (!hadTabindex) {
        fallback.addEventListener("blur", () => fallback.removeAttribute("tabindex"), { once: true });
    }
}

function trapFocus(event, container) {
    const focusable = focusableElements(container);
    if (!focusable.length) {
        event.preventDefault();
        container.focus();
        return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
    }
}

function moedaPorTicker(ticker) {
    const acao = state.acoes.find((a) => a.ticker === ticker);
    return acao ? acao.moeda : "BRL";
}

function nomeEmpresaPorTicker(ticker) {
    const acao = state.acoes.find((a) => a.ticker === ticker);
    return acao ? acao.nomeEmpresa : null;
}

function acaoPorTicker(ticker) {
    return state.acoes.find((a) => a.ticker === ticker) || null;
}

function fmtMoeda(valor, moeda) {
    if (valor == null) return "—";
    const cur = moeda === "USD" ? "USD" : "BRL";
    try {
        return new Intl.NumberFormat(cur === "USD" ? "en-US" : "pt-BR", { style: "currency", currency: cur }).format(Number(valor));
    } catch {
        return `${valor} ${moeda || ""}`.trim();
    }
}

function fmtNumero(valor) {
    if (valor == null) return "—";
    return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 }).format(Number(valor));
}

function fmtData(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function fmtCnpj(c) {
    const d = onlyDigits(c);
    if (d.length !== 14) return c || "—";
    return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8,12)}-${d.slice(12)}`;
}

function mercadoTag(m) {
    return m === "EUA" ? `<span class="tag">US EUA</span>` : `<span class="tag">BR Brasil</span>`;
}

// Monograma (inicial do ticker) sempre por baixo: se o logo falhar (bloqueador,
// rede, ticker sem logo) o listener abaixo tira so a <img> e a inicial fica.
// Listener (fase de captura) em vez de onerror inline: a CSP bloqueia handler inline.
document.addEventListener("error", (e) => { if (e.target.matches?.(".acao-logo img")) e.target.remove(); }, true);
function acaoLogoHTML(a, size = 24) {
    const img = a.logoUrl
        ? `<img src="${esc(a.logoUrl)}" alt="" width="${size}" height="${size}">`
        : "";
    return `<span class="acao-logo" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px" aria-hidden="true">${esc((a.ticker || "?")[0])}${img}</span>`;
}

/* ---------------------------- Icones (SVG) ---------------------------- */
function icone(nome, size = 14) {
    const paths = {
        refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
        expand: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
        badgeCheck: '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/>',
        mapPin: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
        kebab: '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>',
        trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="${size}" height="${size}" style="vertical-align:-2px">${paths[nome] || ""}</svg>`;
}

function fmtResultado(valor, moeda) {
    if (valor == null) return '<span class="pl pl-zero">—</span>';
    const n = Number(valor);
    if (n === 0) return `<span class="pl pl-zero">${esc(fmtMoeda(0, moeda))}</span>`;
    const cls = n > 0 ? "pl-pos" : "pl-neg";
    const sinal = n > 0 ? "+" : "-";
    return `<span class="pl ${cls}">${sinal}${esc(fmtMoeda(Math.abs(n), moeda))}</span>`;
}

/**
 * Deriva a taxa de cambio implicita do campo ja convertido que a API manda
 * pra acoes EUA (cotacaoAtualBRL) -- evita um endpoint dedicado de cambio,
 * a mesma taxa serve pra converter qualquer outro valor daquela acao
 * (preco medio, valor investido, valor de uma operacao) no frontend.
 */
function taxaCambioPorTicker(ticker) {
    const a = state.acoes.find((x) => x.ticker === ticker);
    if (!a || a.moeda !== "USD" || a.cotacaoAtualBRL == null || !a.cotacaoAtual) return null;
    return Number(a.cotacaoAtualBRL) / Number(a.cotacaoAtual);
}

function fmtConvertido(valorNaMoedaOriginal, ticker) {
    const taxa = taxaCambioPorTicker(ticker);
    if (taxa == null || valorNaMoedaOriginal == null) return "";
    return `<span class="valor-convertido">≈ ${esc(fmtMoeda(Number(valorNaMoedaOriginal) * taxa, "BRL"))}</span>`;
}

/**
 * Agrupa posicoes (que sao por acao+corretora) em uma linha por acao para a
 * Visao Geral -- pedido do professor: o preco medio ali deve ser o preco
 * medio da acao como um todo, nao um preco medio por corretora repetido em
 * varias linhas. precoMedio agregado = soma dos valorInvestido / soma das
 * quantidades (media ponderada), pois valorInvestido de cada posicao ja e
 * precoMedio*quantidade (ver CarteiraService). A tabela completa "Minhas
 * posicoes" continua por corretora, que e o propósito dela.
 */
function consolidarPosicoesPorAcao(posicoes) {
    const porAcao = new Map();
    for (const p of posicoes) {
        let g = porAcao.get(p.acaoTicker);
        if (!g) {
            g = { acaoTicker: p.acaoTicker, quantidade: 0, valorInvestido: 0, valorAtual: null, corretoras: [] };
            porAcao.set(p.acaoTicker, g);
        }
        g.quantidade += Number(p.quantidade);
        g.valorInvestido += Number(p.valorInvestido);
        if (p.valorAtual != null) g.valorAtual = (g.valorAtual ?? 0) + Number(p.valorAtual);
        g.corretoras.push(p.corretoraNome);
    }
    return Array.from(porAcao.values()).map((g) => ({
        ...g,
        precoMedio: g.quantidade > 0 ? g.valorInvestido / g.quantidade : 0,
    }));
}

/* --------------------------- Toasts ------------------------------ */
function toast(titulo, msg = "", tipo = "ok") {
    const el = document.createElement("div");
    el.className = `rendo-toast glass-surface ${tipo}`;
    const corpo = document.createElement("div");
    corpo.className = "t-body";
    const b = document.createElement("b");
    b.textContent = titulo;
    corpo.append(b, document.createTextNode(msg));
    el.append(corpo);
    $("#toasts").appendChild(el);
    setTimeout(() => {
        el.style.transition = "opacity .3s, transform .3s";
        el.style.opacity = "0";
        el.style.transform = "translateX(16px)";
        setTimeout(() => el.remove(), 320);
    }, tipo === "err" ? 6000 : 3800);
}

/* ----------------------- Navegacao de views ---------------------- */
const VIEW_META = {
    "visao-geral": ["Visão geral", "Resumo da sua carteira"],
    "acoes": ["Ações", "Catálogo de ações e cotações"],
    "posicoes": ["Minhas posições", "Suas posições por ação e corretora"],
    "operacoes": ["Operações", "Histórico de compras e vendas"],
    "corretoras": ["Corretoras", "Instituições validadas via CNPJ, CEP e CVM"],
    "admin": ["Administração", "Contas do site: números, status e carteiras"],
};

const mobileSidebarMedia = window.matchMedia("(max-width: 860px)");
let sidebarPreviouslyFocused = null;

function setSidebarOpen(open, { focus = true, restoreFocus = false } = {}) {
    const sidebar = $("#sidebar");
    const toggle = $("#menuToggle");
    const backdrop = $("#sidebarBackdrop");
    const mobile = mobileSidebarMedia.matches;
    const shouldOpen = mobile && open;

    if (shouldOpen && !sidebar.classList.contains("open")) {
        sidebarPreviouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : toggle;
    }

    sidebar.classList.toggle("open", shouldOpen);
    toggle.setAttribute("aria-expanded", String(shouldOpen));
    backdrop.classList.toggle("hidden", !shouldOpen);

    if (mobile) {
        sidebar.toggleAttribute("inert", !shouldOpen);
        sidebar.setAttribute("aria-hidden", String(!shouldOpen));
    } else {
        sidebar.toggleAttribute("inert", false);
        sidebar.removeAttribute("aria-hidden");
    }

    if (shouldOpen && focus) {
        ($("#sidebarClose") || focusableElements(sidebar)[0] || sidebar).focus();
    } else if (!shouldOpen && restoreFocus && mobile) {
        const target = sidebarPreviouslyFocused?.isConnected ? sidebarPreviouslyFocused : toggle;
        target?.focus();
        sidebarPreviouslyFocused = null;
    }
}

function syncSidebarForMediaChange() {
    const sidebar = $("#sidebar");
    const activeElement = document.activeElement;
    const focusWasOnClose = activeElement === $("#sidebarClose");
    const focusWasInsideSidebar = sidebar.contains(activeElement);
    const enteringMobile = mobileSidebarMedia.matches;

    setSidebarOpen(false, { focus: false, restoreFocus: false });

    if (!enteringMobile && focusWasOnClose) {
        focusStableDashboardTarget($("#menuToggle"));
    } else if (enteringMobile && focusWasInsideSidebar) {
        focusStableDashboardTarget($("#viewTitle"));
    }
}

/* ---------------------------- Movimento ---------------------------- */
const reduzMovimento = window.matchMedia("(prefers-reduced-motion: reduce)");

// Conta do ultimo valor mostrado ate o novo (easeOutCubic). O ultimo quadro
// usa o proprio valor, entao o texto final e identico ao formatador.
function contar(el, valor, formatar, html = false) {
    const mostrar = (v) => { if (html) el.innerHTML = formatar(v); else el.textContent = formatar(v); };
    const ate = Number(valor);
    const de = Number(el.dataset.valor ?? 0);
    el.dataset.valor = ate;
    cancelAnimationFrame(el._contagem);
    if (reduzMovimento.matches || de === ate || !Number.isFinite(ate)) { mostrar(ate); return; }
    const inicio = performance.now(), duracao = 900;
    const passo = (agora) => {
        const k = Math.min((agora - inicio) / duracao, 1);
        mostrar(k < 1 ? de + (ate - de) * (1 - (1 - k) ** 3) : ate);
        if (k < 1) el._contagem = requestAnimationFrame(passo);
    };
    el._contagem = requestAnimationFrame(passo);
}

function semValor(el) {
    cancelAnimationFrame(el._contagem);
    delete el.dataset.valor;
    el.textContent = "—";
}

// Blocos da secao entram em cascata (fade + blur), como no video de referencia.
function entrarEmCascata(view) {
    if (reduzMovimento.matches || typeof view.animate !== "function") return;
    view.querySelectorAll(":scope > :not(.stats-grid):not(.pl-grid):not(.insights-grid), .stats-grid > *, .pl-grid > *, .insights-grid > *")
        .forEach((el, i) => el.animate(
            [
                { opacity: 0, transform: "translateY(16px) scale(0.98)", filter: "blur(8px)" },
                { opacity: 1, transform: "none", filter: "blur(0)" },
            ],
            { duration: 560, delay: Math.min(i, 10) * 60, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" }
        ));
}

function setView(view) {
    $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    $$(".view").forEach((v) => v.classList.add("hidden"));
    $(`#view-${view}`).classList.remove("hidden");
    entrarEmCascata($(`#view-${view}`));
    const [t, s] = VIEW_META[view] || VIEW_META["visao-geral"];
    $("#viewTitle").textContent = t;
    $("#viewSubtitle").textContent = s;
    setSidebarOpen(false, { focus: false, restoreFocus: true });
    if (view === "admin") carregarAdmin();
}

/* ------------------- Administração (só ADMIN) ------------------- */
// A seção só existe no HTML de quem é ADMIN; os endpoints também exigem ADMIN.
const admin = { pagina: 0, totalPaginas: 1, usuarios: [] };

async function carregarAdmin(pagina = admin.pagina) {
    try {
        const [est, page] = await Promise.all([
            api("/usuarios/estatisticas"),
            api(`/usuarios?page=${pagina}&size=20&sort=id`),
        ]);
        const inteiro = (v) => String(Math.round(v));
        contar($("#admTotal"), est.total, inteiro);
        contar($("#admAtivas"), est.ativas, inteiro);
        contar($("#admBloqueadas"), est.bloqueadas, inteiro);
        contar($("#admNaoVerificado"), est.emailNaoVerificado, inteiro);
        contar($("#admAdmins"), est.administradores, inteiro);
        contar($("#admNovas"), est.novasUltimos30Dias, inteiro);
        const meta = page.page || page;
        admin.pagina = pagina;
        admin.totalPaginas = Math.max(1, meta.totalPages ?? 1);
        admin.usuarios = page.content || [];
        $("#countUsuarios").textContent = meta.totalElements ?? admin.usuarios.length;
        renderUsuariosAdmin();
    } catch (e) {
        toast("Falha na administração", e.message, "err");
    }
}

function renderUsuariosAdmin() {
    const filtro = $("#filterUsuarios").value.trim().toLowerCase();
    const lista = admin.usuarios.filter((u) => !filtro
        || (u.nome || "").toLowerCase().includes(filtro) || (u.email || "").toLowerCase().includes(filtro));
    $("#emptyUsuarios").classList.toggle("hidden", lista.length > 0);
    $("#labelPaginaUsuarios").textContent = `Página ${admin.pagina + 1} de ${admin.totalPaginas}`;
    $("#btnUsuariosAnterior").disabled = admin.pagina <= 0;
    $("#btnUsuariosProxima").disabled = admin.pagina >= admin.totalPaginas - 1;
    $("#tableUsuarios tbody").innerHTML = lista.map((u) => {
        const ehAdmin = u.role === "ADMIN";
        // Na própria linha, nada de papel/bloqueio: o servidor recusaria (422).
        const souEu = (u.email || "").toLowerCase() === euEmail;
        const botao = (acao, texto, extra = "") =>
            `<button class="btn btn-sm btn-ghost" type="button" data-adm-acao="${acao}" data-id="${esc(u.id)}" data-nome="${esc(u.nome)}"${extra}>${texto}</button>`;
        const acaoStatus = souEu || ehAdmin ? "" : u.ativo ? botao("bloquear", "Bloquear") : botao("desbloquear", "Desbloquear");
        const acaoPapel = souEu ? "" : ehAdmin ? botao("papel", "Tornar usuário", ' data-role="USER"') : botao("papel", "Tornar admin", ' data-role="ADMIN"');
        return `
        <tr>
            <td>${esc(u.nome)}</td>
            <td>${esc(u.email)}</td>
            <td>${ehAdmin ? '<span class="tag tag-admin">Admin</span>' : '<span class="tag">Usuário</span>'}</td>
            <td>${u.ativo ? '<span class="tag tag-cvm">Ativa</span>' : '<span class="tag tag-sell">Bloqueada</span>'}</td>
            <td>${esc(u.dataCadastro ? new Date(u.dataCadastro + "T00:00:00").toLocaleDateString("pt-BR") : "—")}</td>
            <td class="acoes-admin">
                ${botao("carteira", "Carteira")}
                ${acaoPapel}
                ${botao("senha", "Senha")}
                ${acaoStatus}
            </td>
        </tr>`;
    }).join("");
}

async function acaoAdmin(evento) {
    const botao = evento.target.closest("[data-adm-acao]");
    if (!botao) return;
    const { admAcao: acao, id, nome, role } = botao.dataset;
    if (acao === "carteira") return verCarteiraUsuario(id, nome);
    if (acao === "papel") return alterarPapelUsuario(id, nome, role);
    if (acao === "senha") return redefinirSenhaUsuario(id, nome);

    const bloquear = acao === "bloquear";
    const { isConfirmed } = await Swal.fire({
        title: bloquear ? "Bloquear esta conta?" : "Desbloquear esta conta?",
        text: bloquear ? "A pessoa não conseguirá entrar até ser desbloqueada." : "A pessoa volta a poder entrar.",
        icon: "question",
        showCancelButton: true,
        confirmButtonText: bloquear ? "Bloquear" : "Desbloquear",
        cancelButtonText: "Cancelar",
    });
    if (!isConfirmed) return;
    try {
        await api(`/usuarios/${encodeURIComponent(id)}/${bloquear ? "bloquear" : "desbloquear"}`, { method: "PATCH" });
        toast(bloquear ? "Conta bloqueada" : "Conta desbloqueada");
        carregarAdmin();
    } catch (e) {
        toast("Falha na administração", e.message, "err");
    }
}

const euEmail = ($("#view-admin")?.dataset.eu || "").toLowerCase();

async function alterarPapelUsuario(id, nome, role) {
    const promover = role === "ADMIN";
    const { isConfirmed } = await Swal.fire({
        titleText: promover ? `Tornar ${nome} administrador?` : `Tirar o acesso de administrador de ${nome}?`,
        text: promover ? "A conta passa a ver e gerenciar todas as contas do site." : "A conta volta a ser um usuário comum.",
        icon: "question",
        showCancelButton: true,
        confirmButtonText: promover ? "Tornar admin" : "Tornar usuário",
        cancelButtonText: "Cancelar",
    });
    if (!isConfirmed) return;
    try {
        await api(`/usuarios/${encodeURIComponent(id)}/papel`, { method: "PATCH", body: JSON.stringify({ role }) });
        toast(promover ? "Conta promovida a administrador" : "Conta voltou a ser usuário");
        carregarAdmin();
    } catch (e) {
        toast("Falha na administração", e.message, "err");
    }
}

async function redefinirSenhaUsuario(id, nome) {
    const { value: senha } = await Swal.fire({
        titleText: `Nova senha de ${nome}`,
        input: "password",
        inputLabel: "8+ caracteres, com maiúscula e minúscula",
        inputAttributes: { autocomplete: "new-password", minlength: "8" },
        showCancelButton: true,
        confirmButtonText: "Redefinir",
        cancelButtonText: "Cancelar",
        // Mesma regra do servidor (que valida de novo).
        inputValidator: (v) => (v.length >= 8 && /\p{Ll}/u.test(v) && /\p{Lu}/u.test(v))
            ? undefined : "Use 8+ caracteres, com letra maiúscula e minúscula.",
    });
    if (!senha) return;
    try {
        await api(`/usuarios/${encodeURIComponent(id)}/senha`, { method: "PUT", body: JSON.stringify({ senha }) });
        toast("Senha redefinida", `${nome} já pode entrar com a nova senha.`);
    } catch (e) {
        toast("Falha na administração", e.message, "err");
    }
}

async function criarContaAdmin(evento) {
    evento.preventDefault();
    const form = evento.target;
    const corpo = {
        nome: form.nome.value.trim(),
        email: form.email.value.trim(),
        cpf: onlyDigits(form.cpf.value),
        senha: form.senha.value,
        role: form.role.value,
    };
    const botao = $("#btnNovaConta");
    botao.disabled = true;
    try {
        const conta = await api("/usuarios/admin", { method: "POST", body: JSON.stringify(corpo) });
        toast("Conta criada", `${conta.nome} já pode entrar.`);
        form.reset();
        $$("input", form).forEach((campo) => campo.setAttribute("readonly", ""));
        carregarAdmin();
    } catch (e) {
        toast("Não foi possível criar a conta", e.message, "err");
    } finally {
        botao.disabled = false;
    }
}

async function verCarteiraUsuario(id, nome) {
    try {
        const posicoes = await api(`/carteiras/${encodeURIComponent(id)}`);
        const linhas = posicoes.map((p) => `
            <tr><td>${esc(p.acaoTicker)}</td><td>${esc(p.corretoraNome)}</td>
            <td class="num">${esc(fmtNumero(p.quantidade))}</td>
            <td class="num">${esc(fmtMoeda(p.valorInvestido, moedaPorTicker(p.acaoTicker)))}</td></tr>`).join("");
        Swal.fire({
            title: `Carteira de ${esc(nome)}`,
            html: posicoes.length
                ? `<div class="table-wrap"><table class="table"><thead><tr><th>Ticker</th><th>Corretora</th><th class="num">Qtd</th><th class="num">Investido</th></tr></thead><tbody>${linhas}</tbody></table></div>`
                : "Nenhuma posição em carteira.",
            width: 640,
            confirmButtonText: "Fechar",
        });
    } catch (e) {
        toast("Falha na administração", e.message, "err");
    }
}

/* ---------------------------- Render ------------------------------ */
function renderVisaoGeral() {
    const brl = (v) => fmtMoeda(v, "BRL");
    const inteiro = (v) => String(Math.round(v));
    if (state.saldo) {
        contar($("#statSaldoDisponivel"), state.saldo.saldoDisponivel, brl);
        contar($("#statSaldoInicial"), state.saldo.saldoInicial, brl);
    } else {
        semValor($("#statSaldoDisponivel"));
        semValor($("#statSaldoInicial"));
    }
    contar($("#statPosicoes"), state.posicoes.length, inteiro);
    contar($("#statCorretoras"), state.corretoras.length, inteiro);

    let naoRealizado = 0;
    let valorPosicoesBRL = 0;
    for (const p of state.posicoes) {
        if (p.valorAtual == null || p.valorInvestido == null) continue;
        const moeda = moedaPorTicker(p.acaoTicker);
        let taxa = 1;
        if (moeda === "USD") {
            taxa = taxaCambioPorTicker(p.acaoTicker);
            if (taxa == null) continue; // taxa indisponivel -- exclui em vez de tratar como 1:1
        }
        naoRealizado += (Number(p.valorAtual) - Number(p.valorInvestido)) * taxa;
        valorPosicoesBRL += Number(p.valorAtual) * taxa;
    }
    if (state.saldo) contar($("#statPatrimonioTotal"), Number(state.saldo.saldoDisponivel) + valorPosicoesBRL, brl);
    else semValor($("#statPatrimonioTotal"));
    const realizado = state.operacoes
        .filter((o) => o.tipo === "VENDA" && o.status === "ATIVA")
        .reduce((s, o) => s + Number(o.lucroPrejuizoRealizado || 0) * Number(o.taxaCambio || 1), 0);

    const resultado = (v) => fmtResultado(v, "BRL");
    contar($("#statNaoRealizado"), naoRealizado, resultado, true);
    contar($("#statRealizado"), realizado, resultado, true);

    renderRendimentoChart();
    renderBarrasEAnel(valorPosicoesBRL);

    const dash = $("#dashPosicoes");
    const consolidado = consolidarPosicoesPorAcao(state.posicoes);
    const recentes = consolidado.slice(0, 6);
    if (!recentes.length) {
        dash.innerHTML = `<div class="empty">Nenhuma posição ainda. Vá em <b>Ações</b> para comprar.</div>`;
        return;
    }
    dash.innerHTML = recentes.map((g) => {
        const moeda = moedaPorTicker(g.acaoTicker);
        const acao = acaoPorTicker(g.acaoTicker);
        const resultado = g.valorAtual != null ? g.valorAtual - g.valorInvestido : null;
        const corretoraLabel = g.corretoras.length === 1 ? g.corretoras[0] : `${g.corretoras.length} corretoras`;
        const corretoraBadge = g.corretoras.length === 1 ? g.corretoras[0].slice(0, 2).toUpperCase() : `×${g.corretoras.length}`;
        return `
        <div class="mini-row">
            <span class="m-ativo">
                ${acao ? acaoLogoHTML(acao, 22) : ""}
                <span class="m-ativo-info">
                    <span class="m-ticker">${esc(g.acaoTicker)}</span>
                    ${acao && acao.nomeEmpresa ? `<span class="m-empresa">${esc(acao.nomeEmpresa)}</span>` : ""}
                </span>
            </span>
            <span class="m-corretora">
                <span class="m-corretora-badge">${esc(corretoraBadge)}</span>
                ${esc(corretoraLabel)}
            </span>
            <span class="m-qtd">${esc(fmtNumero(g.quantidade))} un.</span>
            <span class="m-preco-medio">${esc(fmtMoeda(g.precoMedio, moeda))}</span>
            <span class="m-preco-atual">${acao && acao.cotacaoAtual != null ? esc(fmtMoeda(acao.cotacaoAtual, moeda)) : "—"}</span>
            <span class="m-resultado">${fmtResultado(resultado, moeda)}</span>
            <span class="m-valor">${esc(fmtMoeda(g.valorAtual, moeda))}${fmtConvertido(g.valorAtual, g.acaoTicker)}</span>
        </div>`;
    }).join("");

    renderSparklineNaoRealizado();
}

// Reaproveita a MESMA serie ja buscada pro grafico principal (state.rendimento
// = rendimento total realizado+nao-realizado ao longo do tempo) -- nao e uma
// decomposicao exata de "so nao realizado", mas e dado real, nao inventado; o
// rotulo do card ja deixa claro que e sobre a carteira como um todo.
function renderSparklineNaoRealizado() {
    const svg = $("#sparklineNaoRealizado");
    if (!svg) return;
    const pontos = state.rendimento.slice(-20);
    if (pontos.length < 2) { svg.innerHTML = ""; return; }

    const valores = pontos.map((p) => Number(p.rendimento));
    const min = Math.min(...valores), max = Math.max(...valores);
    const range = (max - min) || 1;
    const coords = valores.map((v, i) => {
        const x = (i / (valores.length - 1)) * 100;
        const y = 26 - ((v - min) / range) * 24 - 1;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const cor = valores[valores.length - 1] >= valores[0]
        ? semanticColor("--success-text")
        : semanticColor("--danger-text");
    svg.innerHTML = `<polyline pathLength="1" points="${coords.join(" ")}" fill="none" stroke="${cor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></polyline>`;
}

// Barras: valor atual de cada acao em R$ (USD convertido pela taxa da propria
// acao); a maior fica em destaque. Anel: fatia do patrimonio que esta em acoes.
function renderBarrasEAnel(valorPosicoesBRL) {
    const barras = consolidarPosicoesPorAcao(state.posicoes)
        .map((g) => {
            const taxa = moedaPorTicker(g.acaoTicker) === "USD" ? taxaCambioPorTicker(g.acaoTicker) : 1;
            return { ticker: g.acaoTicker, valor: g.valorAtual != null && taxa != null ? g.valorAtual * taxa : 0 };
        })
        .filter((b) => b.valor > 0)
        .sort((a, b) => b.valor - a.valor)
        .slice(0, 8);

    const wrap = $("#barrasCarteira");
    $("#barrasResumo").textContent = barras.length ? `${barras.length} ${barras.length === 1 ? "ação" : "ações"}` : "";
    if (!barras.length) {
        wrap.innerHTML = `<div class="empty">Nenhuma posição ainda. Vá em <b>Ações</b> para comprar.</div>`;
    } else {
        const max = barras[0].valor;
        wrap.innerHTML = barras.map((b, i) => `
            <div class="barra${i === 0 ? " destaque" : ""}" style="--i:${i}" title="${esc(b.ticker)}: ${esc(fmtMoeda(b.valor, "BRL"))}">
                <span class="barra-valor">${esc(fmtMoeda(b.valor, "BRL"))}</span>
                <span class="barra-coluna" style="height:${Math.max((b.valor / max) * 100, 4).toFixed(1)}%"></span>
                <span class="barra-rotulo">${esc(b.ticker)}</span>
            </div>`).join("");
    }

    const patrimonio = state.saldo ? Number(state.saldo.saldoDisponivel) + valorPosicoesBRL : 0;
    const pct = patrimonio > 0 ? (valorPosicoesBRL / patrimonio) * 100 : 0;
    contar($("#anelPercentual"), pct, (v) => `${Math.round(v)}%`);
    $("#anelLegenda").textContent = patrimonio > 0 ? `de ${fmtMoeda(patrimonio, "BRL")}` : "do patrimônio";
    const anel = $("#anelProgresso");
    // Proximo quadro: garante que a transicao parte do valor anterior.
    requestAnimationFrame(() => { anel.style.strokeDashoffset = String(100 - pct); });
}

/* ------------------------------- IBOV ------------------------------- */
// Widget decorativo da sidebar: dado real (brapi, mesmo provider ja usado
// pras acoes brasileiras). Falha silenciosamente (widget some) em vez de
// quebrar o dashboard -- e um extra, nao um dado essencial da carteira.
async function carregarIbovespa() {
    try {
        const r = await fetch("/mercado/ibovespa");
        if (!r.ok) throw new Error("ibovespa indisponivel");
        const indice = await r.json();
        $("#ibovNome").textContent = indice.nome;
        $("#ibovPontos").textContent = fmtNumero(indice.pontos) + " pts";
        const variacao = Number(indice.variacaoPercentual || 0);
        const el = $("#ibovVariacao");
        el.textContent = `${variacao >= 0 ? "+" : ""}${variacao.toFixed(2)}%`;
        el.dataset.colorToken = variacao >= 0 ? "--success-text" : "--danger-text";
        el.style.color = semanticColor(el.dataset.colorToken);
        $("#sidebarIbov").classList.remove("hidden");
    } catch {
        $("#sidebarIbov")?.classList.add("hidden");
    }
}

const PERIODO_DIAS = { "1D": 1, "1M": 30, "3M": 90, "6M": 180, "1A": 365, TUDO: null };

function filtrarPontosPorPeriodo(pontos, periodo) {
    const dias = PERIODO_DIAS[periodo];
    if (!dias) return pontos;
    const corte = Date.now() - dias * 24 * 60 * 60 * 1000;
    return pontos.filter((p) => new Date(p.timestamp).getTime() >= corte);
}

function renderRendimentoChart() {
    const wrap = $("#rendimentoChartWrap");
    const svg = $("#rendimentoChart");
    wrap.querySelector(".empty")?.remove();
    wrap.querySelector(".chart-skeleton")?.remove();
    wrap.querySelectorAll(".chart-axis-y, .chart-axis-x").forEach((el) => el.remove());

    const pontos = filtrarPontosPorPeriodo(state.rendimento, state.periodoChart);
    pontosChartAtual = [];

    if (pontos.length < 2) {
        svg.classList.add("hidden");
        $("#chartTooltip").classList.remove("show");
        const msg = state.rendimento.length < 2
            ? "Ainda não há pontos suficientes pro gráfico. Compre uma ação e atualize a cotação pra começar a ver o rendimento."
            : "Sem dados suficientes nesse período.";
        wrap.insertAdjacentHTML("beforeend", `<div class="empty">${msg}</div>`);
        return;
    }
    svg.classList.remove("hidden");

    const W = 600, H = 220, PAD_X = 8, PAD_Y = 16;
    const tempos = pontos.map((p) => new Date(p.timestamp).getTime());
    const valores = pontos.map((p) => Number(p.rendimento));

    const tMin = Math.min(...tempos), tMax = Math.max(...tempos);
    const tRange = tMax - tMin;
    const vMin = Math.min(0, ...valores), vMax = Math.max(0, ...valores);
    const vRange = (vMax - vMin) || 1;

    const xDe = (i) => tRange > 0 ? PAD_X + ((tempos[i] - tMin) / tRange) * (W - 2 * PAD_X) : (W / (pontos.length - 1)) * i;
    const yDe = (v) => H - PAD_Y - ((v - vMin) / vRange) * (H - 2 * PAD_Y);

    pontosChartAtual = pontos.map((p, i) => ({ x: xDe(i), y: yDe(valores[i]), valor: valores[i], data: p.timestamp }));
    const coords = pontosChartAtual.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`);

    const ultimo = valores[valores.length - 1];
    const cor = ultimo >= 0 ? semanticColor("--success-text") : semanticColor("--danger-text");
    const yZero = yDe(0);

    // Grid horizontal discreto: 3 linhas guia (25/50/75% da altura util).
    const grid = [0.25, 0.5, 0.75].map((f) => {
        const y = (PAD_Y + (H - 2 * PAD_Y) * f).toFixed(1);
        return `<line x1="0" y1="${y}" x2="${W}" y2="${y}" class="rendimento-grid"></line>`;
    }).join("");

    const areaId = "rendimentoAreaGrad";
    const area = `M${coords[0]} L${coords.join(" L")} L${pontosChartAtual[pontosChartAtual.length - 1].x.toFixed(1)},${H} L${pontosChartAtual[0].x.toFixed(1)},${H} Z`;

    svg.innerHTML = `
        <defs>
            <linearGradient id="${areaId}" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${cor}" stop-opacity="0.5"></stop>
                <stop offset="100%" stop-color="${cor}" stop-opacity="0"></stop>
            </linearGradient>
        </defs>
        ${grid}
        <line x1="0" y1="${yZero.toFixed(1)}" x2="${W}" y2="${yZero.toFixed(1)}" class="rendimento-zero"></line>
        <path d="${area}" class="rendimento-area" fill="url(#${areaId})"></path>
        <line class="rendimento-guide hidden" id="rendimentoGuide" x1="0" y1="0" x2="0" y2="${H}"></line>
        <polyline pathLength="1" points="${coords.join(" ")}" class="rendimento-linha" style="stroke:${cor}"></polyline>
        <circle class="rendimento-ponto-hover hidden" id="rendimentoPontoHover" style="stroke:${cor}" cx="0" cy="0"></circle>
    `;

    wrap.querySelectorAll(".chart-axis-y, .chart-axis-x").forEach((el) => el.remove());
    wrap.insertAdjacentHTML("beforeend", `
        <div class="chart-axis-y">
            <span style="top:${(PAD_Y / H * 100).toFixed(1)}%">${esc(fmtMoeda(vMax, "BRL"))}</span>
            <span style="top:${((H - PAD_Y) / H * 100).toFixed(1)}%">${esc(fmtMoeda(vMin, "BRL"))}</span>
        </div>
        <div class="chart-axis-x">
            <span>${esc(fmtData(pontos[0].timestamp))}</span>
            <span>${esc(fmtData(pontos[pontos.length - 1].timestamp))}</span>
        </div>
    `);
}

function moverTooltipChart(clientX, clientY) {
    if (!pontosChartAtual.length) return;
    const svg = $("#rendimentoChart");
    const wrap = $("#rendimentoChartWrap");
    const tooltip = $("#chartTooltip");
    const svgRect = svg.getBoundingClientRect();
    const wrapRect = wrap.getBoundingClientRect();
    if (clientX < svgRect.left || clientX > svgRect.right) { esconderTooltipChart(); return; }

    const escalaX = svgRect.width / 600;
    const xAlvo = (clientX - svgRect.left) / escalaX;
    let maisProximo = pontosChartAtual[0];
    for (const p of pontosChartAtual) {
        if (Math.abs(p.x - xAlvo) < Math.abs(maisProximo.x - xAlvo)) maisProximo = p;
    }

    const ponto = $("#rendimentoPontoHover");
    if (ponto) {
        ponto.setAttribute("cx", maisProximo.x.toFixed(1));
        ponto.setAttribute("cy", maisProximo.y.toFixed(1));
        ponto.classList.remove("hidden");
    }
    const guia = $("#rendimentoGuide");
    if (guia) {
        guia.setAttribute("x1", maisProximo.x.toFixed(1));
        guia.setAttribute("x2", maisProximo.x.toFixed(1));
        guia.classList.remove("hidden");
    }

    const pxX = (svgRect.left - wrapRect.left) + maisProximo.x * escalaX;
    const pxY = (svgRect.top - wrapRect.top) + maisProximo.y;
    tooltip.style.left = `${pxX}px`;
    tooltip.style.top = `${pxY}px`;
    tooltip.innerHTML = `<span class="tt-data">${esc(fmtData(maisProximo.data))}</span><span class="tt-valor">${esc(fmtMoeda(maisProximo.valor, "BRL"))}</span>`;
    tooltip.classList.add("show");
}

function esconderTooltipChart() {
    $("#chartTooltip")?.classList.remove("show");
    $("#rendimentoPontoHover")?.classList.add("hidden");
    $("#rendimentoGuide")?.classList.add("hidden");
}

function refreshSemanticColors() {
    const ibovVariacao = $("#ibovVariacao");
    if (ibovVariacao?.dataset.colorToken) {
        ibovVariacao.style.color = semanticColor(ibovVariacao.dataset.colorToken);
    }
    renderSparklineNaoRealizado();
    renderRendimentoChart();
}

function mudarPeriodoChart(periodo) {
    state.periodoChart = periodo;
    $$(".chart-periodo").forEach((b) => b.classList.toggle("active", b.dataset.periodo === periodo));
    renderRendimentoChart();
}

function renderAcoes() {
    const filtro = $("#filterAcoes").value.trim().toLowerCase();
    const tbody = $("#tableAcoes tbody");
    const lista = state.acoes.filter((a) =>
        !filtro || (a.ticker || "").toLowerCase().includes(filtro) || (a.nomeEmpresa || "").toLowerCase().includes(filtro));

    $("#countAcoes").textContent = state.acoes.length;
    $("#emptyAcoes").classList.toggle("hidden", state.acoes.length > 0);

    tbody.innerHTML = lista.map((a) => `
        <tr>
            <td><div class="acao-ticker-col">${acaoLogoHTML(a)}${esc(a.ticker)}</div></td>
            <td>${esc(a.nomeEmpresa || "—")}</td>
            <td>${mercadoTag(a.mercado)}</td>
            <td class="num">${esc(fmtMoeda(a.cotacaoAtual, a.moeda))}${a.cotacaoAtualBRL != null ? `<span class="valor-convertido">≈ ${esc(fmtMoeda(a.cotacaoAtualBRL, "BRL"))}</span>` : ""}</td>
            <td class="acoes-col">
                <button class="btn btn-buy btn-icon" data-buy="${a.id}">Comprar</button>
                <button class="btn btn-ghost btn-icon" title="Atualizar cotação" data-refresh-acao="${a.id}">${icone("refresh")}</button>
                <button class="btn btn-ghost btn-icon" title="Detalhes" data-detail-acao="${a.id}">${icone("expand")}</button>
                <button class="btn btn-ghost btn-icon" title="Excluir" data-delete-acao="${a.id}">${icone("trash")}</button>
            </td>
        </tr>`).join("");

    if (state.acoes.length && !lista.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty">Nenhum resultado para o filtro.</td></tr>`;
    }
}

function corretorasDasPosicoes() {
    return [...new Set(state.posicoes.map((p) => p.corretoraNome).filter(Boolean))].sort();
}

function popularFiltroCorretoras() {
    const select = $("#filterPosicoesCorretora");
    const atual = select.value;
    const opcoes = corretorasDasPosicoes();
    select.innerHTML = `<option value="">Todas as corretoras</option>` +
        opcoes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    if (opcoes.includes(atual)) select.value = atual;
}

function resultadoPosicao(p) {
    const resultado = Number(p.valorAtual) - Number(p.valorInvestido);
    if (resultado > 0) return "lucro";
    if (resultado < 0) return "prejuizo";
    return "neutro";
}

function renderPosicoes() {
    const filtro = $("#filterPosicoes").value.trim().toLowerCase();
    const mercado = $("#filterPosicoesMercado").value;
    const corretora = $("#filterPosicoesCorretora").value;
    const filtroResultado = $("#filterPosicoesResultado").value;
    const tbody = $("#tablePosicoes tbody");
    const lista = state.posicoes.filter((p) =>
        (!filtro || (p.acaoTicker || "").toLowerCase().includes(filtro) || (p.corretoraNome || "").toLowerCase().includes(filtro)) &&
        (!mercado || acaoPorTicker(p.acaoTicker)?.mercado === mercado) &&
        (!corretora || p.corretoraNome === corretora) &&
        (!filtroResultado || resultadoPosicao(p) === filtroResultado));

    $("#countPosicoes").textContent = lista.length;
    $("#emptyPosicoes").classList.toggle("hidden", state.posicoes.length > 0);

    tbody.innerHTML = lista.map((p, i) => {
        const moeda = moedaPorTicker(p.acaoTicker);
        const resultado = p.valorAtual != null ? Number(p.valorAtual) - Number(p.valorInvestido) : null;
        return `
        <tr>
            <td>${esc(p.acaoTicker)}</td>
            <td>${esc(p.corretoraNome)}</td>
            <td class="num">${esc(fmtNumero(p.quantidade))}</td>
            <td class="num">${esc(fmtMoeda(p.precoMedio, moeda))}${fmtConvertido(p.precoMedio, p.acaoTicker)}</td>
            <td class="num">${esc(fmtMoeda(p.valorInvestido, moeda))}${fmtConvertido(p.valorInvestido, p.acaoTicker)}</td>
            <td class="num">${esc(fmtMoeda(p.valorAtual, moeda))}${fmtConvertido(p.valorAtual, p.acaoTicker)}</td>
            <td class="num">${fmtResultado(resultado, moeda)}${fmtConvertido(resultado, p.acaoTicker)}</td>
            <td class="acoes-col">
                <button class="btn btn-sell btn-icon" data-sell="${i}">Vender</button>
                <button class="btn btn-ghost btn-icon" data-transferir="${i}">Transferir</button>
            </td>
        </tr>`;
    }).join("");

    if (state.posicoes.length && !lista.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="empty">Nenhum resultado para o filtro.</td></tr>`;
    }
}

function tipoTag(tipo) {
    if (tipo === "COMPRA") return '<span class="tag tag-buy">COMPRA</span>';
    if (tipo === "VENDA") return '<span class="tag tag-sell">VENDA</span>';
    if (tipo === "TRANSFERENCIA_SAIDA") return '<span class="tag">TRANSF. (saída)</span>';
    if (tipo === "TRANSFERENCIA_ENTRADA") return '<span class="tag">TRANSF. (entrada)</span>';
    return `<span class="tag">${esc(tipo)}</span>`;
}

function renderOperacoes() {
    const filtro = $("#filterOperacoes").value.trim().toLowerCase();
    const tbody = $("#tableOperacoes tbody");
    const lista = state.operacoes.filter((o) => !filtro || (o.acaoTicker || "").toLowerCase().includes(filtro));

    $("#countOperacoes").textContent = state.operacoes.length;
    $("#emptyOperacoes").classList.toggle("hidden", state.operacoes.length > 0);

    tbody.innerHTML = lista.map((o) => {
        const moeda = moedaPorTicker(o.acaoTicker);
        // Usa a taxa de cambio gravada na propria operacao (a taxa real, historica,
        // travada no momento da negociacao) -- NAO a taxa de agora. O dinheiro que
        // realmente entrou/saiu do saldo usou essa taxa historica (SaldoCalculator),
        // entao a exibicao precisa bater com isso, nao com a cotacao atual do cambio.
        const taxaHistorica = o.taxaCambio != null && Number(o.taxaCambio) !== 1 ? Number(o.taxaCambio) : null;
        const convertidoPreco = taxaHistorica != null
            ? `<span class="valor-convertido">≈ ${esc(fmtMoeda(Number(o.precoUnitario) * taxaHistorica, "BRL"))}</span>`
            : "";
        const convertidoResultado = taxaHistorica != null
            ? `<span class="valor-convertido">≈ ${esc(fmtMoeda(Number(o.lucroPrejuizoRealizado || 0) * taxaHistorica, "BRL"))}</span>`
            : "";
        return `
        <tr>
            <td>${esc(fmtData(o.dataHora))}</td>
            <td>${esc(o.acaoTicker)}</td>
            <td>${esc(o.corretoraNome)}</td>
            <td>${tipoTag(o.tipo)}</td>
            <td class="num">${esc(fmtNumero(o.quantidade))}</td>
            <td class="num">${esc(fmtMoeda(o.precoUnitario, moeda))}${convertidoPreco}</td>
            <td>${o.status === "CANCELADA" ? '<span class="tag">Cancelada</span>' : '<span class="tag tag-cvm">Ativa</span>'}</td>
            <td class="num">${o.tipo === "VENDA" ? fmtResultado(o.lucroPrejuizoRealizado, moeda) + convertidoResultado : '<span class="pl pl-zero">—</span>'}</td>
        </tr>`;
    }).join("");

    if (state.operacoes.length && !lista.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="empty">Nenhum resultado para o filtro.</td></tr>`;
    }

    const pag = state.operacoesPagina;
    $("#labelPaginaOperacoes").textContent = `Página ${pag.numero + 1} de ${Math.max(pag.totalPages, 1)}`;
    $("#btnOperacoesAnterior").disabled = pag.numero <= 0;
    $("#btnOperacoesProxima").disabled = pag.numero >= pag.totalPages - 1;
}

async function mudarPaginaOperacoes(delta) {
    const alvo = state.operacoesPagina.numero + delta;
    if (alvo < 0 || alvo >= state.operacoesPagina.totalPages) return;
    await carregarOperacoes(alvo);
    renderOperacoes();
}

function renderCorretoras() {
    const filtro = $("#filterCorretoras").value.trim().toLowerCase();
    const filtroCnpj = onlyDigits(filtro);
    const wrap = $("#cardsCorretoras");
    const lista = state.corretoras.filter((c) =>
        !filtro ||
        (c.razaoSocial || "").toLowerCase().includes(filtro) ||
        (c.nomeFantasia || "").toLowerCase().includes(filtro) ||
        (filtroCnpj && onlyDigits(c.cnpj).includes(filtroCnpj)));

    $("#countCorretoras").textContent = state.corretoras.length;
    $("#emptyCorretoras").classList.toggle("hidden", state.corretoras.length > 0);

    wrap.innerHTML = lista.map((c) => `
        <div class="ccard glass-surface glass-interactive" role="button" tabindex="0" data-detail-corretora="${c.id}">
            <div class="ccard-top">
                <div>
                    <h3>${esc(c.nomeFantasia || c.razaoSocial || "—")}</h3>
                    ${c.nomeFantasia && c.razaoSocial ? `<div class="fantasia">${esc(c.razaoSocial)}</div>` : ""}
                </div>
                ${c.validadaNaCvm ? `<span class="tag tag-cvm">${icone("badgeCheck", 12)} CVM</span>` : ""}
            </div>
            <div class="row">${esc(fmtCnpj(c.cnpj))}</div>
            <div class="row">${icone("mapPin", 13)} <b>${esc(c.cidade || "—")}${c.uf ? "/" + esc(c.uf) : ""}</b></div>
        </div>`).join("");

    if (state.corretoras.length && !lista.length) {
        wrap.innerHTML = `<div class="empty">Nenhum resultado para o filtro.</div>`;
    }
}

function renderTudo() {
    renderVisaoGeral();
    renderAcoes();
    popularFiltroCorretoras();
    renderPosicoes();
    renderOperacoes();
    renderCorretoras();
}

/* --------------------------- Carregar ------------------------------ */
async function carregarOperacoes(pagina = 0) {
    const resp = await api(`/carteiras/me/operacoes?page=${pagina}&size=20`);
    state.operacoes = resp.content || [];
    state.operacoesPagina = { numero: resp.number ?? pagina, totalPages: resp.totalPages ?? 1 };
}

function mostrarSkeletonChart() {
    const wrap = $("#rendimentoChartWrap");
    $("#rendimentoChart")?.classList.add("hidden");
    esconderTooltipChart();
    wrap.querySelector(".empty")?.remove();
    if (!wrap.querySelector(".chart-skeleton")) {
        wrap.insertAdjacentHTML("beforeend", `<div class="chart-skeleton"></div>`);
    }
}

async function carregarTudo() {
    mostrarSkeletonChart();
    try {
        // Ações e corretoras pedem uma página grande porque o dashboard as usa
        // como cache completo (dropdown do modal de compra, lookup de moeda por
        // ticker, botões de detalhe) -- não é só a tabela do catálogo.
        const [saldo, posicoes, acoes, corretoras, rendimento] = await Promise.all([
            api("/carteiras/me/saldo"),
            api("/carteiras/me"),
            api("/acoes?size=1000"),
            api("/corretoras?size=1000"),
            api("/carteiras/me/rendimento-historico"),
        ]);
        state.saldo = saldo;
        state.posicoes = posicoes || [];
        state.acoes = acoes.content || [];
        state.corretoras = corretoras.content || [];
        state.rendimento = rendimento || [];
        await carregarOperacoes(state.operacoesPagina.numero);
        renderTudo();
    } catch (e) {
        toast("Falha ao carregar dados", e.message, "err");
    }
    carregarIbovespa(); // widget decorativo -- nao bloqueia nem falha o resto do dashboard
}

/* --------------------------- Detalhes ------------------------------ */
let modalCloseTimer = null;
let modalAnimationFrame = null;
let modalTransitionHandler = null;
let modalGeneration = 0;
let modalClosing = false;
let modalPreviouslyFocused = null;

function cleanupModalLifecycle(modal) {
    if (modalTransitionHandler) {
        modal.removeEventListener("transitionend", modalTransitionHandler);
        modalTransitionHandler = null;
    }
    if (modalCloseTimer !== null) {
        window.clearTimeout(modalCloseTimer);
        modalCloseTimer = null;
    }
    if (modalAnimationFrame !== null) {
        window.cancelAnimationFrame(modalAnimationFrame);
        modalAnimationFrame = null;
    }
}

function abrirModal(html) {
    const modal = $("#modal");
    const dialog = modal.querySelector(".rendo-modal");
    const wasHidden = modal.classList.contains("hidden");
    const generation = ++modalGeneration;
    cleanupModalLifecycle(modal);
    modalClosing = false;
    if (wasHidden && document.activeElement instanceof HTMLElement) {
        modalPreviouslyFocused = document.activeElement;
    }
    $("#modalContent").innerHTML = html;
    modal.setAttribute("aria-hidden", "false");
    modal.classList.remove("hidden");
    modalAnimationFrame = requestAnimationFrame(() => {
        modalAnimationFrame = null;
        if (generation !== modalGeneration || modal.classList.contains("hidden")) return;
        modal.classList.add("open");
        (focusableElements(dialog)[0] || dialog).focus();
    });
}

function fecharModal() {
    const modal = $("#modal");
    if (modal.classList.contains("hidden") || modalClosing) return;
    const generation = ++modalGeneration;
    cleanupModalLifecycle(modal);
    modalClosing = true;
    modal.classList.remove("open");
    const finish = () => {
        if (generation !== modalGeneration) return;
        cleanupModalLifecycle(modal);
        modal.classList.add("hidden");
        modal.setAttribute("aria-hidden", "true");
        modalClosing = false;
        const focusTarget = modalPreviouslyFocused;
        modalPreviouslyFocused = null;
        focusStableDashboardTarget(focusTarget);
    };
    modalTransitionHandler = (event) => {
        if (event.target !== modal) return;
        if (event.propertyName !== "opacity") return;
        finish();
    };
    modal.addEventListener("transitionend", modalTransitionHandler);
    modalCloseTimer = window.setTimeout(finish, 260);
}

function abrirDetalheCorretora(card) {
    const corretora = state.corretoras.find((item) => item.id === Number(card.dataset.detailCorretora));
    if (corretora) abrirModal(detalheCorretoraHTML(corretora));
}

function detalheAcaoHTML(a) {
    return `
        <h2>${acaoLogoHTML(a, 32)}${esc(a.ticker)} ${mercadoTag(a.mercado)}</h2>
        <p class="sub">${esc(a.nomeEmpresa || "Empresa não informada")}</p>
        <div class="detail-grid">
            <div class="detail-item"><span class="k">Cotação atual</span><span class="v">${esc(fmtMoeda(a.cotacaoAtual, a.moeda))}${a.cotacaoAtualBRL != null ? `<span class="valor-convertido">≈ ${esc(fmtMoeda(a.cotacaoAtualBRL, "BRL"))}</span>` : ""}</span></div>
            <div class="detail-item"><span class="k">Atualizada em</span><span class="v">${esc(fmtData(a.dataHoraCotacao))}</span></div>
        </div>
        <div style="margin-top:20px; display:flex; gap:10px; flex-wrap:wrap">
            <button class="btn btn-buy" data-buy="${a.id}">Comprar</button>
            <button class="btn" data-refresh-acao="${a.id}">${icone("refresh")} Atualizar cotação</button>
        </div>`;
}

function detalheCorretoraHTML(c) {
    const endereco = [c.logradouro, c.numero, c.complemento].filter(Boolean).join(", ");
    // PosicaoDTO nao expoe corretoraId (mesma limitacao ja anotada em
    // abrirVendaModal), entao o vinculo com essa corretora e por nome mesmo.
    const nomeCorretora = c.nomeFantasia || c.razaoSocial;
    const posicoes = state.posicoes.filter((p) => p.corretoraNome === nomeCorretora && Number(p.quantidade) > 0);

    return `
        <h2>${esc(nomeCorretora)} ${c.validadaNaCvm ? `<span class="tag tag-cvm">${icone("badgeCheck", 12)} CVM</span>` : ""}</h2>
        <p class="sub">${esc(c.razaoSocial || "")}</p>
        <div class="detail-grid">
            <div class="detail-item"><span class="k">CNPJ</span><span class="v">${esc(fmtCnpj(c.cnpj))}</span></div>
            <div class="detail-item"><span class="k">Situação cadastral</span><span class="v">${esc(c.situacaoCadastral || "—")}</span></div>
            <div class="detail-item"><span class="k">E-mail</span><span class="v">${esc(c.email || "—")}</span></div>
            <div class="detail-item"><span class="k">Telefone</span><span class="v">${esc(c.telefone || "—")}</span></div>
            <div class="detail-item detail-full"><span class="k">Endereço</span><span class="v">${esc(endereco || "—")}</span></div>
            <div class="detail-item"><span class="k">Cidade / UF</span><span class="v">${esc(c.cidade || "—")}${c.uf ? " / " + esc(c.uf) : ""}</span></div>
        </div>
        <h3 style="margin-top:20px">Ações nessa corretora</h3>
        ${posicoes.length ? `
        <table class="table" style="min-width:0">
            <thead><tr><th>Ticker</th><th class="num">Qtd</th><th class="num">Preço médio</th></tr></thead>
            <tbody>
                ${posicoes.map((p) => `
                <tr>
                    <td>${esc(p.acaoTicker)}</td>
                    <td class="num">${esc(fmtNumero(p.quantidade))}</td>
                    <td class="num">${esc(fmtMoeda(p.precoMedio, moedaPorTicker(p.acaoTicker)))}</td>
                </tr>`).join("")}
            </tbody>
        </table>` : `<div class="empty">Nenhuma ação nessa corretora.</div>`}`;
}

/* ----------------------- Modal de operacao -------------------------- */
// Mercado fracionario brasileiro so negocia em unidades inteiras (1, 2, 3...);
// fracao de acao (0,5) so existe nos EUA. O backend recusa o resto, mas o
// input ja nasce certo pra nao deixar nem tentar.
function stepQuantidade(acao) {
    return acao.mercado === "BRASIL"
        ? { step: "1", min: "1" }
        : { step: "any", min: "0.000001" };
}

function abrirCompraModal(acaoId) {
    const a = state.acoes.find((x) => x.id === acaoId);
    if (!a) return;
    const cotacao = a.cotacaoAtual != null ? Number(a.cotacaoAtual) : "";
    const qtdStep = stepQuantidade(a);

    abrirModal(`
        <h2>Comprar ${esc(a.ticker)} ${tipoTag("COMPRA")}</h2>
        <p class="sub">${esc(a.nomeEmpresa || "")}</p>
        <form id="formOperacao" class="form" data-tipo="COMPRA">
            <label class="field">
                <span>Corretora</span>
                <select name="corretoraId" required>
                    <option value="">Selecione…</option>
                    ${state.corretoras.map((c) => `<option value="${c.id}">${esc(c.nomeFantasia || c.razaoSocial)} — ${esc(fmtCnpj(c.cnpj))}</option>`).join("")}
                </select>
            </label>
            <label class="field">
                <span>Quantidade</span>
                <input name="quantidade" type="number" min="${qtdStep.min}" step="${qtdStep.step}" placeholder="Ex.: 100" required />
            </label>
            <label class="field">
                <span>Preço unitário</span>
                <input name="precoUnitario" type="number" min="0.01" step="0.01" value="${cotacao}" required />
            </label>
            <div id="opResumo"></div>
            <button class="btn btn-buy" type="submit" id="btnOperacao">Confirmar compra</button>
            <p class="form-hint">A compra recalcula o preço médio da posição nessa corretora.</p>
        </form>`);

    ligarResumoOperacao(a, null);
}

function abrirVendaModal(posicaoIndex) {
    const p = state.posicoes[posicaoIndex];
    if (!p) return;
    const a = state.acoes.find((x) => x.ticker === p.acaoTicker);
    const corretora = state.corretoras.find((c) => c.nomeFantasia === p.corretoraNome);
    if (!a || !corretora) {
        // ponytail: resolucao de id via ticker/nomeFantasia porque PosicaoDTO
        // nao expoe acaoId/corretoraId -- adicionar esses campos ao DTO se
        // nomeFantasia deixar de ser um identificador confiavel o bastante.
        toast("Não foi possível abrir a venda", "Ação ou corretora não encontrada no catálogo.", "err");
        return;
    }
    const cotacao = a.cotacaoAtual != null ? Number(a.cotacaoAtual) : "";
    const qtdStep = stepQuantidade(a);

    abrirModal(`
        <h2>Vender ${esc(p.acaoTicker)} ${tipoTag("VENDA")}</h2>
        <p class="sub">${esc(p.corretoraNome)}</p>
        <div class="op-info">Posição atual: <b>${esc(fmtNumero(p.quantidade))} un.</b> a preço médio de <b>${esc(fmtMoeda(p.precoMedio, moedaPorTicker(p.acaoTicker)))}</b></div>
        <form id="formOperacao" class="form" data-tipo="VENDA" data-acao-id="${a.id}" data-corretora-id="${corretora.id}">
            <label class="field">
                <span>Quantidade (máx. ${esc(fmtNumero(p.quantidade))})</span>
                <input name="quantidade" type="number" min="${qtdStep.min}" max="${p.quantidade}" step="${qtdStep.step}" placeholder="Ex.: 50" required />
            </label>
            <label class="field">
                <span>Preço unitário</span>
                <input name="precoUnitario" type="number" min="0.01" step="0.01" value="${cotacao}" required />
            </label>
            <div id="opResumo"></div>
            <button class="btn btn-sell" type="submit" id="btnOperacao">Confirmar venda</button>
            <p class="form-hint">A venda calcula o lucro/prejuízo: (preço de venda − preço médio) × quantidade.</p>
        </form>`);

    ligarResumoOperacao(a, p);
}

function abrirTransferenciaModal(posicaoIndex) {
    const p = state.posicoes[posicaoIndex];
    if (!p) return;
    const a = state.acoes.find((x) => x.ticker === p.acaoTicker);
    const corretoraOrigem = state.corretoras.find((c) => c.nomeFantasia === p.corretoraNome);
    if (!a || !corretoraOrigem) {
        toast("Não foi possível abrir a transferência", "Ação ou corretora não encontrada no catálogo.", "err");
        return;
    }
    const destinos = state.corretoras.filter((c) => c.id !== corretoraOrigem.id);
    if (!destinos.length) {
        toast("Sem corretora de destino", "Cadastre outra corretora para transferir essa posição.", "err");
        return;
    }
    const qtdStep = stepQuantidade(a);

    abrirModal(`
        <h2>Transferir ${esc(p.acaoTicker)}</h2>
        <p class="sub">De ${esc(p.corretoraNome)}</p>
        <div class="op-info">Posição atual: <b>${esc(fmtNumero(p.quantidade))} un.</b> a preço médio de <b>${esc(fmtMoeda(p.precoMedio, moedaPorTicker(p.acaoTicker)))}</b></div>
        <form id="formTransferencia" class="form" data-acao-id="${a.id}" data-corretora-origem-id="${corretoraOrigem.id}">
            <label class="field">
                <span>Corretora de destino</span>
                <select name="corretoraDestinoId" required>
                    <option value="">Selecione…</option>
                    ${destinos.map((c) => `<option value="${c.id}">${esc(c.nomeFantasia || c.razaoSocial)} — ${esc(fmtCnpj(c.cnpj))}</option>`).join("")}
                </select>
            </label>
            <label class="field">
                <span>Quantidade (máx. ${esc(fmtNumero(p.quantidade))})</span>
                <input name="quantidade" type="number" min="${qtdStep.min}" max="${p.quantidade}" step="${qtdStep.step}" placeholder="Ex.: 50" required />
            </label>
            <button class="btn" type="submit" id="btnTransferencia">Confirmar transferência</button>
            <p class="form-hint">Mantém o preço médio de origem — não é uma venda, só muda de custódia.</p>
        </form>`);

    $("#formTransferencia").addEventListener("submit", (e) => submitTransferencia(e, a));
    setTimeout(() => $("#formTransferencia").corretoraDestinoId.focus(), 50);
}

async function submitTransferencia(e, acao) {
    e.preventDefault();
    const form = e.target;
    const btn = $("#btnTransferencia");

    const acaoId = Number(form.dataset.acaoId);
    const corretoraOrigemId = Number(form.dataset.corretoraOrigemId);
    const corretoraDestinoId = Number(form.corretoraDestinoId.value);
    const quantidade = Number(form.quantidade.value);

    if (!corretoraDestinoId) return toast("Validação", "Selecione a corretora de destino.", "err");
    if (!quantidade || quantidade <= 0) return toast("Validação", "Informe uma quantidade válida.", "err");

    const { isConfirmed } = await Swal.fire({
        title: "Confirmar transferência",
        html: `Transferir <b>${esc(fmtNumero(quantidade))}</b> un. de <b>${esc(acao.ticker)}</b>?`,
        showCancelButton: true,
        confirmButtonText: "Confirmar transferência",
        cancelButtonText: "Cancelar",
    });
    if (!isConfirmed) return;

    setLoading(btn, true, "Transferindo…");
    try {
        await api("/operacoes/transferencias", {
            method: "POST",
            body: JSON.stringify({ acaoId, corretoraOrigemId, corretoraDestinoId, quantidade }),
        });
        toast("Transferência registrada", `${quantidade} un. de ${acao.ticker}`, "ok");
        fecharModal();
        await carregarTudo();
    } catch (err) {
        toast("Falha na transferência", err.message, "err");
    } finally {
        setLoading(btn, false, "Confirmar transferência");
    }
}

function ligarResumoOperacao(acao, posicao) {
    const form = $("#formOperacao");
    const moeda = acao.moeda;
    const calcResumo = () => {
        const qtd = Number(form.quantidade.value || 0);
        const preco = Number(form.precoUnitario.value || 0);
        const box = $("#opResumo");
        if (!qtd || qtd <= 0 || !preco) { box.innerHTML = ""; return; }
        const total = qtd * preco;
        let html = `<div class="op-resumo-row"><span>Valor total</span><b>${esc(fmtMoeda(total, moeda))}${fmtConvertido(total, acao.ticker)}</b></div>`;
        if (posicao) {
            const resultado = (preco - Number(posicao.precoMedio)) * qtd;
            html += `<div class="op-resumo-row"><span>Resultado estimado</span>${fmtResultado(resultado, moeda)}${fmtConvertido(resultado, acao.ticker)}</div>`;
        }
        box.innerHTML = html;
    };
    form.quantidade.addEventListener("input", calcResumo);
    form.precoUnitario.addEventListener("input", calcResumo);
    calcResumo();
    form.addEventListener("submit", (e) => submitOperacao(e, acao));
    setTimeout(() => (form.corretoraId || form.quantidade).focus(), 50);
}

async function submitOperacao(e, acao) {
    e.preventDefault();
    const form = e.target;
    const tipo = form.dataset.tipo;
    const btn = $("#btnOperacao");

    const acaoId = tipo === "COMPRA" ? acao.id : Number(form.dataset.acaoId);
    const corretoraId = tipo === "COMPRA" ? Number(form.corretoraId.value) : Number(form.dataset.corretoraId);
    const quantidade = Number(form.quantidade.value);
    const precoUnitario = Number(form.precoUnitario.value);

    if (tipo === "COMPRA" && !corretoraId) return toast("Validação", "Selecione uma corretora.", "err");
    if (!quantidade || quantidade <= 0) return toast("Validação", "Informe uma quantidade válida.", "err");
    if (!precoUnitario || precoUnitario <= 0) return toast("Validação", "Informe um preço unitário válido.", "err");

    const resumoHtml = $("#opResumo").innerHTML;
    const { isConfirmed } = await Swal.fire({
        title: tipo === "COMPRA" ? "Confirmar compra" : "Confirmar venda",
        html: `<div class="swal-resumo">${resumoHtml}</div>`,
        showCancelButton: true,
        confirmButtonText: tipo === "COMPRA" ? "Confirmar compra" : "Confirmar venda",
        cancelButtonText: "Cancelar",
    });
    if (!isConfirmed) return;

    setLoading(btn, true, tipo === "COMPRA" ? "Comprando…" : "Vendendo…");
    try {
        await api("/operacoes", {
            method: "POST",
            body: JSON.stringify({ acaoId, corretoraId, tipo, quantidade, precoUnitario }),
        });
        toast(tipo === "COMPRA" ? "Compra registrada" : "Venda registrada", `${quantidade} un. de ${acao.ticker}`, "ok");
        fecharModal();
        await carregarTudo();
    } catch (err) {
        toast(tipo === "COMPRA" ? "Falha na compra" : "Falha na venda", err.message, "err");
    } finally {
        setLoading(btn, false, tipo === "COMPRA" ? "Confirmar compra" : "Confirmar venda");
    }
}

/* ------------------------- Acoes: submit ---------------------------- */
async function submitAcao(e) {
    e.preventDefault();
    const btn = $("#btnSalvarAcao");
    const fd = new FormData(e.target);
    const body = { ticker: (fd.get("ticker") || "").trim().toUpperCase(), mercado: fd.get("mercado") };
    if (!body.ticker) return toast("Validação", "Informe o ticker.", "err");

    setLoading(btn, true, "Cadastrando…");
    try {
        const nova = await api("/acoes", { method: "POST", body: JSON.stringify(body) });
        toast("Ação cadastrada", `${nova.ticker} — ${fmtMoeda(nova.cotacaoAtual, nova.moeda)}`, "ok");
        e.target.reset();
        await carregarTudo();
    } catch (err) {
        toast("Não foi possível cadastrar", err.message, "err");
    } finally {
        setLoading(btn, false, "Cadastrar ação");
    }
}

async function buscarAcao(e) {
    e.preventDefault();
    const ticker = $("#buscaTicker").value.trim();
    const box = $("#buscaAcaoResultado");
    if (!ticker) return;
    box.innerHTML = `<div class="loading-row"><span class="spin"></span> Buscando…</div>`;
    try {
        const a = await api(`/acoes/ticker/${encodeURIComponent(ticker)}`);
        box.innerHTML = `<div class="panel glass-surface">${detalheAcaoHTML(a)}</div>`;
    } catch (err) {
        box.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    }
}

async function atualizarCotacao(id) {
    toast("Atualizando cotação…", "", "info");
    try {
        const a = await api(`/acoes/${id}/atualizar-cotacao`, { method: "PUT" });
        toast("Cotação atualizada", `${a.ticker} — ${fmtMoeda(a.cotacaoAtual, a.moeda)}`, "ok");
        await carregarTudo();
    } catch (err) {
        toast("Falha ao atualizar", err.message, "err");
    }
}

async function excluirAcao(id) {
    const a = state.acoes.find((x) => x.id === id);
    if (!a) return;

    const { isConfirmed } = await Swal.fire({
        title: "Excluir ação?",
        html: `Isso remove <b>${esc(a.ticker)}</b> do catálogo. Só é possível excluir ações sem compras/vendas registradas.`,
        icon: "warning",
        showCancelButton: true,
        confirmButtonText: "Excluir",
        cancelButtonText: "Cancelar",
    });
    if (!isConfirmed) return;

    try {
        await api(`/acoes/${id}`, { method: "DELETE" });
        toast("Ação excluída", a.ticker, "ok");
        await carregarTudo();
    } catch (err) {
        toast("Não foi possível excluir", err.message, "err");
    }
}

/* ----------------------- Corretoras: submit -------------------------- */
async function submitCorretora(e) {
    e.preventDefault();
    const btn = $("#btnSalvarCorretora");
    const fd = new FormData(e.target);
    const cnpj = onlyDigits(fd.get("cnpj"));
    if (cnpj.length !== 14) return toast("Validação", "CNPJ deve conter 14 dígitos.", "err");

    setLoading(btn, true, "Validando e cadastrando…");
    try {
        const nova = await api("/corretoras", { method: "POST", body: JSON.stringify({ cnpj }) });
        toast("Corretora cadastrada", nova.nomeFantasia || nova.razaoSocial, "ok");
        e.target.reset();
        await carregarTudo();
    } catch (err) {
        toast("Não foi possível cadastrar", err.message, "err");
    } finally {
        setLoading(btn, false, "Cadastrar corretora");
    }
}

async function buscarCorretora(e) {
    e.preventDefault();
    const cnpj = onlyDigits($("#buscaCnpj").value);
    const box = $("#buscaCorretoraResultado");
    if (!cnpj) return;
    box.innerHTML = `<div class="loading-row"><span class="spin"></span> Buscando…</div>`;
    try {
        const c = await api(`/corretoras/cnpj/${encodeURIComponent(cnpj)}`);
        box.innerHTML = `<div class="panel glass-surface">${detalheCorretoraHTML(c)}</div>`;
    } catch (err) {
        box.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    }
}

/* ----------------------------- UI helpers ---------------------------- */
function setLoading(btn, loading, label) {
    if (!btn) return;
    btn.disabled = loading;
    btn.innerHTML = loading ? `<span class="spin"></span> ${label}` : label;
}

function handleDashboardKeydown(event) {
    const modal = $("#modal");
    if (!modal.classList.contains("hidden")) {
        if (event.key === "Escape") {
            event.preventDefault();
            fecharModal();
        } else if (event.key === "Tab") {
            trapFocus(event, modal.querySelector(".rendo-modal"));
        }
        return;
    }

    const sidebar = $("#sidebar");
    if (mobileSidebarMedia.matches && sidebar.classList.contains("open")) {
        if (event.key === "Escape") {
            event.preventDefault();
            setSidebarOpen(false, { focus: false, restoreFocus: true });
        } else if (event.key === "Tab") {
            trapFocus(event, sidebar);
        }
        return;
    }

    const card = event.target.closest("[data-detail-corretora]");
    if (card && (event.key === "Enter" || event.key === " ")) {
        if (event.key === " ") event.preventDefault();
        abrirDetalheCorretora(card);
    }
}

/* ---------------------------- Eventos --------------------------------- */
function bind() {
    $$(".nav-item").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
    $$("[data-goto]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.goto)));
    $("#menuToggle").addEventListener("click", () => {
        const open = $("#menuToggle").getAttribute("aria-expanded") !== "true";
        setSidebarOpen(open);
    });
    $("#sidebarClose").addEventListener("click", () => setSidebarOpen(false, { focus: false, restoreFocus: true }));
    $("#sidebarBackdrop").addEventListener("click", () => setSidebarOpen(false, { focus: false, restoreFocus: true }));
    mobileSidebarMedia.addEventListener("change", syncSidebarForMediaChange);
    setSidebarOpen(false, { focus: false });
    $("#refreshAll").addEventListener("click", carregarTudo);
    $("#btnTema")?.addEventListener("click", refreshSemanticColors);

    if ($("#view-admin")) {
        $("#tableUsuarios tbody").addEventListener("click", acaoAdmin);
        $("#formNovaConta").addEventListener("submit", criarContaAdmin);
        // Campos nascem readonly (o Chrome nao preenche) e liberam no 1o foco.
        $("#formNovaConta").addEventListener("focusin", (e) => e.target.removeAttribute?.("readonly"));
        $("#filterUsuarios").addEventListener("input", renderUsuariosAdmin);
        $("#btnUsuariosAnterior").addEventListener("click", () => carregarAdmin(admin.pagina - 1));
        $("#btnUsuariosProxima").addEventListener("click", () => carregarAdmin(admin.pagina + 1));
    }

    $("#formAcao").addEventListener("submit", submitAcao);
    $("#formBuscaAcao").addEventListener("submit", buscarAcao);
    $("#formCorretora").addEventListener("submit", submitCorretora);
    $("#formBuscaCorretora").addEventListener("submit", buscarCorretora);

    $("#filterAcoes").addEventListener("input", renderAcoes);
    $("#filterPosicoes").addEventListener("input", renderPosicoes);
    $("#filterPosicoesMercado").addEventListener("change", renderPosicoes);
    $("#filterPosicoesCorretora").addEventListener("change", renderPosicoes);
    $("#filterPosicoesResultado").addEventListener("change", renderPosicoes);
    $("#filterOperacoes").addEventListener("input", renderOperacoes);
    $("#filterCorretoras").addEventListener("input", renderCorretoras);

    $("#btnOperacoesAnterior").addEventListener("click", () => mudarPaginaOperacoes(-1));
    $("#btnOperacoesProxima").addEventListener("click", () => mudarPaginaOperacoes(1));

    $$(".chart-periodo").forEach((b) => b.addEventListener("click", () => mudarPeriodoChart(b.dataset.periodo)));
    const chartWrap = $("#rendimentoChartWrap");
    chartWrap.addEventListener("mousemove", (e) => moverTooltipChart(e.clientX, e.clientY));
    chartWrap.addEventListener("mouseleave", esconderTooltipChart);

    $("#modalClose").addEventListener("click", fecharModal);
    $("#modal").addEventListener("click", (event) => {
        const modal = $("#modal");
        if (event.target !== modal) return;
        fecharModal();
    });
    document.addEventListener("keydown", handleDashboardKeydown);

    document.addEventListener("click", (e) => {
        const kebab = e.target.closest("[data-kebab]");
        if (kebab) {
            const menu = $(`#rowMenu${kebab.dataset.kebab}`);
            const jaAberto = menu.classList.contains("open");
            $$(".row-menu.open").forEach((m) => m.classList.remove("open"));
            if (!jaAberto) menu.classList.add("open");
            return;
        }
        if (!e.target.closest(".row-menu")) $$(".row-menu.open").forEach((m) => m.classList.remove("open"));

        const buy = e.target.closest("[data-buy]");
        if (buy) { abrirCompraModal(Number(buy.dataset.buy)); return; }

        const sell = e.target.closest("[data-sell]");
        if (sell) { abrirVendaModal(Number(sell.dataset.sell)); return; }

        const transferir = e.target.closest("[data-transferir]");
        if (transferir) { abrirTransferenciaModal(Number(transferir.dataset.transferir)); return; }

        const r = e.target.closest("[data-refresh-acao]");
        if (r) { atualizarCotacao(Number(r.dataset.refreshAcao)); return; }

        const del = e.target.closest("[data-delete-acao]");
        if (del) { excluirAcao(Number(del.dataset.deleteAcao)); return; }

        const da = e.target.closest("[data-detail-acao]");
        if (da) {
            const a = state.acoes.find((x) => x.id === Number(da.dataset.detailAcao));
            if (a) abrirModal(detalheAcaoHTML(a));
            return;
        }
        const dc = e.target.closest("[data-detail-corretora]");
        if (dc) {
            abrirDetalheCorretora(dc);
            return;
        }
    });
}

/* ----------------------------- Init ------------------------------------ */
bind();
// Primeira entrada: o app se revela num circulo a partir do centro enquanto o
// splash some, e os cards da visao geral entram em cascata.
window.addEventListener("rendo:page-ready", () => {
    if (!reduzMovimento.matches && typeof Element.prototype.animate === "function") {
        $(".app").animate(
            [{ clipPath: "circle(0% at 50% 50%)" }, { clipPath: "circle(150% at 50% 50%)" }],
            { duration: 900, easing: "cubic-bezier(0.65, 0, 0.35, 1)" }
        );
    }
    entrarEmCascata($(".view:not(.hidden)"));
}, { once: true });
carregarTudo();

/*
 * Sistema de movimento compartilhado (landing, login e dashboard).
 *
 * Comportamentos por atributo, todos com prefers-reduced-motion respeitado:
 *   data-motion                 revela ao entrar na tela.
 *   data-contador="100000"      conta de 0 ate o valor ao entrar na tela. O HTML ja
 *     traz o valor final (SEO e sem JS); data-formato = brl | brl0 | inteiro.
 *   data-luz                    reflexo que segue o ponteiro (--luz-x/--luz-y, CSS em glass.css).
 *   data-inclina="6"            inclinacao maxima em graus na direcao do ponteiro;
 *     data-inclina-area="#id"   area que escuta o ponteiro (padrao: o proprio elemento),
 *     que recebe --mx/--my (-1..1) para parallax em CSS.
 *   data-ima                    atracao magnetica sutil: --ima-x/--ima-y = 25% do deslocamento do
 *     ponteiro ate o centro, no maximo 6 px (CSS em glass.css).
 *   data-resolve                ganha a classe "resolvido" 600 ms depois de ficar 60% visivel
 *     (estado "antes" -> "depois" em CSS); com movimento reduzido, ja comeca resolvido.
 * Luz e inclinacao so com mouse (hover + pointer fine): toque nao inclina nada.
 */
(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const ponteiroFino = window.matchMedia('(hover: hover) and (pointer: fine)');
    const animated = new WeakSet();

    const formatos = {
        brl: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }),
        // minimumFractionDigits explicito: sem ele, engines sem NumberFormat v3 lancam RangeError.
        brl0: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 0 }),
        inteiro: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }),
    };
    const formatar = (valor, formato = 'inteiro') => (formatos[formato] || formatos.inteiro).format(valor);

    window.RendoMotion = { formatar, reduzMovimento: reducedMotion.matches };

    function reveal(element, index) {
        if (animated.has(element)) return;
        animated.add(element);
        if (reducedMotion.matches || typeof element.animate !== 'function') return;

        element.animate(
            [
                { opacity: 0.35, transform: 'translateY(12px)', filter: 'blur(6px)' },
                { opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' }
            ],
            {
                duration: 520,
                delay: Math.min(index, 6) * 45,
                easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
                // 'backwards': segura o 1o quadro no atraso e, no fim, devolve o
                // transform ao CSS. Com 'both' o translateY(0) final ficava preso
                // e vencia o CSS -- o menu do celular nao fechava mais.
                fill: 'backwards'
            }
        );
    }

    /* ------------------------------ Contador ------------------------------ */
    function contar(element) {
        const final = Number(element.dataset.contador);
        const formato = element.dataset.formato;
        const inicio = performance.now();
        const quadro = (agora) => {
            const t = Math.min(1, (agora - inicio) / 1200);
            const suave = 1 - (1 - t) ** 3; // easeOutCubic
            element.textContent = formatar(final * suave, formato);
            if (t < 1) requestAnimationFrame(quadro);
        };
        requestAnimationFrame(quadro);
    }

    function prepararContadores() {
        const contadores = [...document.querySelectorAll('[data-contador]')];
        if (!contadores.length || reducedMotion.matches || !('IntersectionObserver' in window)) return;
        contadores.forEach((el) => { el.textContent = formatar(0, el.dataset.formato); });
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                observer.unobserve(entry.target);
                contar(entry.target);
            });
        }, { threshold: 0.6 });
        contadores.forEach((el) => observer.observe(el));
    }

    /* ------------------------ Luz e inclinacao ---------------------------- */
    // Agrupa eventos do ponteiro num unico quadro por elemento. So mouse: em
    // notebook com tela de toque a media query "pointer: fine" e verdadeira e o
    // toque tambem dispara pointermove -- ima/luz/inclinacao nao devem reagir.
    function porQuadro(fn) {
        let pendente = 0, ultimo = null;
        return (evento) => {
            if (evento.pointerType && evento.pointerType !== 'mouse') return;
            ultimo = evento;
            if (!pendente) pendente = requestAnimationFrame(() => { pendente = 0; fn(ultimo); });
        };
    }

    function ligarLuz(el) {
        el.addEventListener('pointermove', porQuadro((e) => {
            const r = el.getBoundingClientRect();
            el.style.setProperty('--luz-x', `${(e.clientX - r.left).toFixed(0)}px`);
            el.style.setProperty('--luz-y', `${(e.clientY - r.top).toFixed(0)}px`);
            el.classList.add('com-luz');
        }));
        el.addEventListener('pointerleave', () => el.classList.remove('com-luz'));
    }

    function ligarInclinacao(el) {
        const maximo = Number(el.dataset.inclina) || 4;
        const area = (el.dataset.inclinaArea && document.querySelector(el.dataset.inclinaArea)) || el;
        const aplicar = (mx, my) => {
            area.style.setProperty('--mx', mx.toFixed(3));
            area.style.setProperty('--my', my.toFixed(3));
            el.style.transform = `perspective(1200px) rotateX(${(-my * maximo).toFixed(2)}deg) rotateY(${(mx * maximo).toFixed(2)}deg)`;
        };
        area.addEventListener('pointermove', porQuadro((e) => {
            const r = area.getBoundingClientRect();
            const mx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
            const my = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
            aplicar(mx, my);
        }));
        area.addEventListener('pointerleave', () => aplicar(0, 0));
    }

    function ligarIma(el) {
        const limitar = (v) => Math.max(-6, Math.min(6, v));
        el.addEventListener('pointermove', porQuadro((e) => {
            const r = el.getBoundingClientRect();
            el.style.setProperty('--ima-x', `${limitar((e.clientX - (r.left + r.width / 2)) * 0.25).toFixed(1)}px`);
            el.style.setProperty('--ima-y', `${limitar((e.clientY - (r.top + r.height / 2)) * 0.25).toFixed(1)}px`);
        }));
        el.addEventListener('pointerleave', () => {
            el.style.setProperty('--ima-x', '0px');
            el.style.setProperty('--ima-y', '0px');
        });
    }

    function prepararPonteiro() {
        if (reducedMotion.matches || !ponteiroFino.matches) return;
        document.querySelectorAll('[data-luz]').forEach(ligarLuz);
        document.querySelectorAll('[data-inclina]').forEach(ligarInclinacao);
        document.querySelectorAll('[data-ima]').forEach(ligarIma);
    }

    /* ------------------------------ Resolver ------------------------------ */
    function prepararResolucao() {
        const cards = [...document.querySelectorAll('[data-resolve]')];
        if (!cards.length) return;
        if (reducedMotion.matches || !('IntersectionObserver' in window)) {
            cards.forEach((el) => el.classList.add('resolvido'));
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                observer.unobserve(entry.target);
                setTimeout(() => entry.target.classList.add('resolvido'), 600);
            });
        }, { threshold: 0.6 });
        cards.forEach((el) => observer.observe(el));
    }

    let iniciado = false;
    function startMotion() {
        if (iniciado) return;
        iniciado = true;
        prepararContadores();
        prepararPonteiro();
        prepararResolucao();

        const targets = [...document.querySelectorAll('[data-motion]')];
        if (reducedMotion.matches || !('IntersectionObserver' in window)) {
            targets.forEach((element, index) => reveal(element, index));
            return;
        }

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const index = targets.indexOf(entry.target);
                reveal(entry.target, index);
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });

        targets.forEach((element) => observer.observe(element));
    }

    window.addEventListener('rendo:page-ready', startMotion, { once: true });
    if (document.readyState === 'complete') startMotion();
})();

package com.curso.gestaoinvestimentos;

import com.curso.gestaoinvestimentos.dto.OperacaoRequestDTO;
import com.curso.gestaoinvestimentos.exception.RegraDeNegocioException;
import com.curso.gestaoinvestimentos.model.Acao;
import com.curso.gestaoinvestimentos.model.Carteira;
import com.curso.gestaoinvestimentos.model.Corretora;
import com.curso.gestaoinvestimentos.model.Mercado;
import com.curso.gestaoinvestimentos.model.Role;
import com.curso.gestaoinvestimentos.model.StatusOperacao;
import com.curso.gestaoinvestimentos.model.TipoOperacao;
import com.curso.gestaoinvestimentos.model.Usuario;
import com.curso.gestaoinvestimentos.repository.AcaoRepository;
import com.curso.gestaoinvestimentos.repository.CarteiraRepository;
import com.curso.gestaoinvestimentos.repository.CorretoraRepository;
import com.curso.gestaoinvestimentos.repository.OperacaoRepository;
import com.curso.gestaoinvestimentos.repository.PosicaoAtualRepository;
import com.curso.gestaoinvestimentos.repository.UsuarioRepository;
import com.curso.gestaoinvestimentos.service.OperacaoService;
import com.curso.gestaoinvestimentos.service.SaldoCalculator;
import com.curso.gestaoinvestimentos.util.CpfTestFixtures;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Duas abas (ou clique duplo) comprando ao mesmo tempo: as duas liam o mesmo
 * saldo antes de qualquer uma gravar, e o saldo ficava negativo. Com a
 * carteira travada durante a compra, so cabem as compras que o saldo paga.
 */
@SpringBootTest
class CompraConcorrenteIntegrationTest {

    @Autowired private OperacaoService operacaoService;
    @Autowired private UsuarioRepository usuarioRepository;
    @Autowired private CarteiraRepository carteiraRepository;
    @Autowired private AcaoRepository acaoRepository;
    @Autowired private CorretoraRepository corretoraRepository;
    @Autowired private OperacaoRepository operacaoRepository;
    @Autowired private PosicaoAtualRepository posicaoAtualRepository;

    @AfterEach
    void limpar() {
        posicaoAtualRepository.deleteAll();
        operacaoRepository.deleteAll();
        carteiraRepository.deleteAll();
        acaoRepository.deleteAll();
        corretoraRepository.deleteAll();
        usuarioRepository.deleteAll();
    }

    @Test
    void comprasSimultaneasNaoDeixamSaldoNegativo() throws Exception {
        Usuario usuario = new Usuario();
        usuario.setNome("Duas Abas");
        usuario.setEmail("abas@example.com");
        usuario.setCpf(CpfTestFixtures.proximoCpfValido());
        usuario.setSenha("x");
        usuario.setRole(Role.USER);
        usuario.setAtivo(true);
        usuario.setDataCadastro(LocalDate.now());
        usuario = usuarioRepository.save(usuario);

        Carteira carteira = new Carteira();
        carteira.setUsuario(usuario);
        carteira.setDataCriacao(LocalDate.now());
        carteira.setSaldoInicial(new BigDecimal("100000.00"));
        carteira = carteiraRepository.save(carteira);

        Acao acao = new Acao();
        acao.setTicker("ITUB4");
        acao.setNomeEmpresa("Itau");
        acao.setMercado(Mercado.BRASIL);
        acao.setMoeda("BRL");
        acao = acaoRepository.save(acao);

        Corretora corretora = new Corretora();
        corretora.setCnpj("CNPJ-" + System.nanoTime());
        corretora.setNomeFantasia("Corretora Teste");
        corretora.setValidadaNaCvm(true);
        corretora = corretoraRepository.save(corretora);

        // 6 compras de R$ 30.000 com R$ 100.000: no maximo 3 cabem.
        OperacaoRequestDTO compra = new OperacaoRequestDTO(acao.getId(), corretora.getId(), TipoOperacao.COMPRA,
                new BigDecimal("300"), new BigDecimal("100.00"));
        int simultaneas = 6;
        CountDownLatch largada = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(simultaneas);
        List<Future<?>> tentativas = new ArrayList<>();
        for (int i = 0; i < simultaneas; i++) {
            tentativas.add(pool.submit(() -> {
                largada.await();
                return operacaoService.registrar("abas@example.com", compra);
            }));
        }
        largada.countDown();

        int sucessos = 0;
        for (Future<?> tentativa : tentativas) {
            try {
                tentativa.get();
                sucessos++;
            } catch (ExecutionException e) {
                assertThat(e.getCause()).as("recusa deve ser saldo insuficiente (422)")
                        .isInstanceOf(RegraDeNegocioException.class);
            }
        }
        pool.shutdown();

        BigDecimal saldo = SaldoCalculator.calcular(carteira.getSaldoInicial(),
                operacaoRepository.findByCarteiraIdAndStatusOrderByDataHoraAsc(carteira.getId(), StatusOperacao.ATIVA));
        assertThat(sucessos).isEqualTo(3);
        assertThat(saldo).isEqualByComparingTo("10000.00");
    }
}

package com.curso.gestaoinvestimentos.repository;

import com.curso.gestaoinvestimentos.model.Carteira;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;

public interface CarteiraRepository extends JpaRepository<Carteira, Long> {

    Optional<Carteira> findByUsuarioId(Long usuarioId);

    // SELECT ... FOR UPDATE: operacoes da mesma carteira entram uma de cada vez
    // (saldo e posicao sao checados sobre o historico; sem trava, duas compras
    // simultaneas liam o mesmo saldo). Usar dentro de @Transactional.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from Carteira c where c.usuario.id = :usuarioId")
    Optional<Carteira> travarPorUsuarioId(Long usuarioId);
}

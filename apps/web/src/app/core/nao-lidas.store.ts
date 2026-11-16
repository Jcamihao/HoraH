import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import type { NaoLidasDto } from '@hora-h/shared';
import { Api } from './api';
import { AlertaSomService, type CursoresAlerta } from './alerta-som.service';
import { AuthStore } from './auth.store';
import { EstabelecimentoStore } from './estabelecimento.store';

const INTERVALO_MS = 8000;

/**
 * Contador de mensagens novas e de pedidos de atendente do salão. Só para o DONO com cadastro concluído.
 * Falha de rede mantém o último valor. A primeira resposta só inicializa os cursores (nunca toca som).
 */
@Injectable({ providedIn: 'root' })
export class NaoLidasStore {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly salao = inject(EstabelecimentoStore);
  private readonly som = inject(AlertaSomService);

  readonly total = signal(0);
  readonly atendentePendente = signal(0);

  private cursores: CursoresAlerta | null = null;
  private ativo = false;
  private buscando = false;
  /** Sobe a cada desligar: resposta de uma sessão anterior (conta trocada) é descartada. */
  private geracao = 0;
  private chave: string | null = null;
  private temporizador?: ReturnType<typeof setInterval>;

  constructor() {
    effect(() => {
      const ligado = this.auth.logado() && this.auth.ehDono() && this.salao.cadastroConcluido();
      // Outro salão na mesma aba sem passar por "deslogado": recomeça do zero, sem estado do anterior.
      const chave = ligado ? (this.auth.usuario()?.estabelecimentoId ?? '') : null;
      untracked(() => {
        if (chave !== this.chave) this.desligar();
        this.chave = chave;
        if (ligado) this.ligar();
      });
    });
    inject(DestroyRef).onDestroy(() => this.desligar());
  }

  /**
   * Marca a conversa como lida de forma otimista: desconta já da pílula e manda o POST.
   * Falha do POST é tolerada: o próximo ciclo do polling traz o número certo.
   */
  marcarComoLida(telefone: string, naoLidas: number): void {
    if (!this.auth.ehDono()) return; // PROFISSIONAL não tem essas rotas (a API devolveria 403)
    if (naoLidas > 0) this.total.update((t) => Math.max(0, t - naoLidas));
    this.api.post(`/conversas/${encodeURIComponent(telefone)}/lida`).catch(() => undefined);
  }

  private ligar(): void {
    if (this.ativo) return;
    this.ativo = true;
    void this.consultar();
    this.temporizador = setInterval(() => void this.consultar(), INTERVALO_MS);
  }

  private desligar(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = undefined;
    this.ativo = false;
    this.geracao++;
    this.buscando = false;
    this.cursores = null;
    this.total.set(0);
    this.atendentePendente.set(0);
  }

  private async consultar(): Promise<void> {
    if (this.buscando) return;
    this.buscando = true;
    const geracao = this.geracao;
    try {
      const r = await this.api.get<NaoLidasDto>('/conversas/nao-lidas');
      if (geracao !== this.geracao) return; // deslogou ou trocou de conta enquanto a resposta vinha
      // Cursor só cresce: resposta atrasada ou réplica defasada não o faz regredir (e não toca som depois).
      const depois: CursoresAlerta = {
        ultimaEntradaEm: maior(this.cursores?.ultimaEntradaEm ?? null, r.ultimaEntradaEm),
        ultimoPedidoEm: maior(this.cursores?.ultimoPedidoEm ?? null, r.ultimoPedidoEm),
      };
      this.total.set(r.total);
      this.atendentePendente.set(r.atendentePendente);
      this.som.aoAtualizar(this.cursores, depois);
      this.cursores = depois;
    } catch {
      // sem rede: mantém o último valor
    } finally {
      if (geracao === this.geracao) this.buscando = false;
    }
  }
}

function maior(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

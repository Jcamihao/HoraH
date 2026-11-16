import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';

export type ModoAlerta = 'desligado' | 'pedido' | 'todas';

/** Cursores do contador (só crescem). Ver NaoLidasDto em @hora-h/shared. */
export interface CursoresAlerta {
  ultimaEntradaEm: string | null;
  ultimoPedidoEm: string | null;
}

/** Fábrica do contexto de áudio: separada para os testes não tocarem som de verdade. */
export const FABRICA_AUDIO = new InjectionToken<() => AudioContext>('FABRICA_AUDIO', {
  providedIn: 'root',
  factory: () => () => new AudioContext(),
});

const CHAVE = 'hh_aviso_sonoro';
const INTERVALO_MIN_MS = 3000;
const MODOS: ModoAlerta[] = ['desligado', 'pedido', 'todas'];

/**
 * Aviso sonoro do painel. Tom curto de duas notas gerado com Web Audio (sem arquivo de áudio).
 * Guardado por aparelho. Toca só com o painel aberto.
 */
@Injectable({ providedIn: 'root' })
export class AlertaSomService {
  private readonly fabrica = inject(FABRICA_AUDIO);
  private contexto: AudioContext | null = null;
  private ultimoSomEm = Number.NEGATIVE_INFINITY;

  readonly modo = signal<ModoAlerta>(this.lerModo());
  /** Verdadeiro quando o navegador segura o áudio até haver um toque (AudioContext suspenso). */
  readonly bloqueado = signal(false);
  /** Aviso de toque só aparece com o som ligado. */
  readonly precisaToque = computed(() => this.modo() !== 'desligado' && this.bloqueado());

  constructor() {
    // Com o som ligado, já vê se o navegador vai segurar o áudio (aviso antes do primeiro pedido).
    if (this.modo() !== 'desligado') this.verificar();
  }

  definirModo(modo: ModoAlerta): void {
    this.modo.set(modo);
    try {
      localStorage.setItem(CHAVE, modo);
    } catch {
      // Sem armazenamento: vale até recarregar a página.
    }
    if (modo !== 'desligado') this.verificar();
  }

  /**
   * Compara os cursores de duas respostas. `antes` nulo = primeira resposta: só inicializa, nunca toca.
   * Um som por chamada, no máximo um a cada 3 s.
   */
  aoAtualizar(antes: CursoresAlerta | null, depois: CursoresAlerta): void {
    if (!antes) return;
    const modo = this.modo();
    if (modo === 'desligado') return;
    const pedidoNovo = aumentou(antes.ultimoPedidoEm, depois.ultimoPedidoEm);
    const entradaNova = modo === 'todas' && aumentou(antes.ultimaEntradaEm, depois.ultimaEntradaEm);
    if (!pedidoNovo && !entradaNova) return;
    const agora = Date.now();
    if (agora - this.ultimoSomEm < INTERVALO_MIN_MS) return;
    if (this.tocar()) this.ultimoSomEm = agora;
  }

  /** Botão "Testar som" (e o toque que libera o áudio). Toca mesmo com o modo desligado. */
  testar(): void {
    const ctx = this.obterContexto();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      // O clique do botão é o toque que o navegador espera: libera e só então toca.
      void ctx.resume().then(
        () => this.tocar(),
        () => this.bloqueado.set(true),
      );
      return;
    }
    this.tocar();
  }

  /** Aviso "Tocar aqui": o clique do usuário libera o áudio. */
  liberar(): void {
    const ctx = this.obterContexto();
    if (!ctx) return;
    ctx.resume().then(
      () => this.bloqueado.set(ctx.state === 'suspended'),
      () => this.bloqueado.set(true),
    );
  }

  private verificar(): void {
    const ctx = this.obterContexto();
    this.bloqueado.set(ctx?.state === 'suspended');
  }

  /** Devolve true se o som tocou (ou seria tocado). Suspenso: marca o aviso e não toca. */
  private tocar(): boolean {
    const ctx = this.obterContexto();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      this.bloqueado.set(true);
      return false;
    }
    this.bloqueado.set(false);
    try {
      const t = ctx.currentTime;
      this.nota(ctx, 660, t, 0.18);
      this.nota(ctx, 880, t + 0.2, 0.22);
      return true;
    } catch {
      return false;
    }
  }

  private nota(ctx: AudioContext, frequencia: number, inicio: number, duracao: number): void {
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequencia, inicio);
    ganho.gain.setValueAtTime(0.0001, inicio);
    ganho.gain.exponentialRampToValueAtTime(0.25, inicio + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao);
    osc.connect(ganho);
    ganho.connect(ctx.destination);
    osc.start(inicio);
    osc.stop(inicio + duracao + 0.02);
  }

  private obterContexto(): AudioContext | null {
    if (this.contexto) return this.contexto;
    try {
      const ctx = this.fabrica();
      // O navegador pode liberar o áudio sozinho (um toque qualquer na página): o aviso some sem esperar o próximo som.
      ctx.addEventListener?.('statechange', () => this.bloqueado.set(ctx.state === 'suspended'));
      this.contexto = ctx;
      return ctx;
    } catch {
      return null; // navegador sem Web Audio: o aviso sonoro simplesmente não toca
    }
  }

  private lerModo(): ModoAlerta {
    try {
      const salvo = localStorage.getItem(CHAVE) as ModoAlerta | null;
      if (salvo && MODOS.includes(salvo)) return salvo;
    } catch {
      // sem armazenamento = desligado
    }
    return 'desligado';
  }
}

/** Cursor ISO que subiu. Nulo antes conta como "nunca houve" (sobe para qualquer valor). */
function aumentou(antes: string | null, depois: string | null): boolean {
  if (!depois) return false;
  if (!antes) return true;
  return Date.parse(depois) > Date.parse(antes);
}

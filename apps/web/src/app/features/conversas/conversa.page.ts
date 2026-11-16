import { HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { BotConversaDto, MensagemChatDto } from '@hora-h/shared';
import { Api } from '../../core/api';
import { dataDoInstante, horaDoInstante, hojeNoFuso, rotuloDoDia } from '../../core/datas';
import { mensagemDeErro } from '../../core/errors';
import { EstabelecimentoStore } from '../../core/estabelecimento.store';
import { NaoLidasStore } from '../../core/nao-lidas.store';
import { formatarWhatsapp } from '../../core/whatsapp';
import { IconComponent } from '../../shared/icon.component';
import { PainelRotas } from '../../core/painel-rotas';

const INTERVALO_MS = 5000;
const LIMITE = 50;
const LIMITE_TEXTO = 2000;
/** Abaixo desta distância do fim, a conversa considera que o dono está "lendo no fim". */
const MARGEM_FIM = 80;

const SELO_AUTOMATICO: Record<string, string> = {
  CONFIRMACAO: 'Confirmação automática',
  LEMBRETE: 'Lembrete automático',
  CANCELAMENTO_AUTOMATICO: 'Cancelamento automático',
  BOT: 'Resposta automática',
};

type Item =
  | { kind: 'dia'; chave: string; rotulo: string }
  | { kind: 'msg'; chave: string; m: MensagemChatDto; hora: string; saida: boolean; selo: string | null };

@Component({
  selector: 'app-conversa',
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* Mobile: tela cheia por cima da barra de abas (o campo de texto não pode ficar atrás dela).
       Desktop: ocupa toda a largura e altura do painel. */
    :host { display: block; position: fixed; inset: 0; z-index: 40; background: var(--bg); }
    .chat {
      height: 100%;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: calc(12px + env(safe-area-inset-top)) var(--gutter) 0;
    }
    @media (min-width: 960px) {
      :host { position: relative; inset: auto; z-index: auto; height: 100dvh; }
      .chat { padding: 28px 80px 0 32px; } /* folga à direita: botão de tema fixo no canto */
      .cab { padding-right: 14px; }
    }

    /* Cabeçalho: cartão branco, voltar em pílula, avatar de iniciais */
    .cab {
      display: flex;
      align-items: center;
      gap: 12px;
      /* folga à direita: o botão de tema do app fica fixo nesse canto */
      padding: 10px 62px 10px 10px;
      border-radius: var(--r-lg);
      background: var(--surface);
      box-shadow: var(--shadow-card);
    }
    .voltar {
      flex: none;
      display: grid;
      place-items: center;
      width: var(--tap);
      height: var(--tap);
      border-radius: 999px;
      background: var(--off-bg);
      color: var(--ink);
    }
    .avatar {
      flex: none;
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: var(--orange-100);
      color: var(--orange-ink);
      font-weight: 700;
    }
    .cab__texto { min-width: 0; display: grid; }
    .cab__nome { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--ink); }
    .cab__sub { color: var(--ink-2); font-size: var(--fs-caption); font-variant-numeric: tabular-nums; }

    .aviso { margin: 0; padding: 10px 14px; font-size: var(--fs-caption); line-height: 1.4; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .aviso__botao { min-height: var(--tap); padding: 4px 12px; font-size: var(--fs-caption); }

    /* Fio de mensagens direto sobre o fundo da página */
    .fio {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 4px 2px 12px;
    }
    .carregar-antes { align-self: center; margin-bottom: 8px; color: var(--orange-ink); font-size: var(--fs-small); font-weight: 600; min-height: var(--tap); padding: 0 16px; border-radius: 999px; background: var(--surface); box-shadow: var(--shadow-card); }
    .carregar-antes:disabled { opacity: 0.45; }
    .dia {
      align-self: center;
      margin: 12px 0 6px;
      padding: 4px 12px;
      border-radius: 999px;
      background: var(--off-bg);
      color: var(--ink-2);
      font-size: 0.6875rem;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }

    .msg { display: flex; flex-direction: column; gap: 3px; max-width: min(78%, 720px); }
    .msg--entrada { align-self: flex-start; align-items: flex-start; }
    .msg--saida { align-self: flex-end; align-items: flex-end; }
    .bolha {
      padding: 9px 14px;
      border-radius: var(--r-md);
      font-size: var(--fs-body);
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    /* Cliente: cartão branco. Você: faixa forte (preto no claro, laranja no escuro, como os controles ativos). Automática: papel neutro. */
    .bolha--entrada { background: var(--surface); color: var(--ink); border-bottom-left-radius: 4px; box-shadow: var(--shadow-card); }
    .bolha--saida { background: var(--seg-on); color: #fff; border-bottom-right-radius: 4px; }
    .bolha--auto { background: var(--off-bg); color: var(--ink); }
    .selo {
      display: block;
      margin-bottom: 3px;
      color: var(--ink-2);
      font-size: 0.6875rem;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }
    .texto { white-space: pre-wrap; }
    .meta {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding-inline: 4px;
      color: var(--ink-2);
      font-size: var(--fs-caption);
      font-variant-numeric: tabular-nums;
    }
    .meta svg { display: block; }
    .meta--lida { color: var(--ok); }
    .meta--falhou { color: var(--bad); font-weight: 600; }

    .erro { margin: 0; }
    .vazio-chat { margin: auto; text-align: center; color: var(--ink-2); padding: 24px; }

    /* Digitação: cartão flutuante com campo e botão redondo laranja */
    .barra {
      flex: none;
      display: flex;
      align-items: flex-end;
      gap: 8px;
      margin-bottom: calc(10px + env(safe-area-inset-bottom));
      padding: 6px 6px 6px 8px;
      border-radius: var(--r-xl);
      background: var(--surface);
      box-shadow: var(--shadow-card);
    }
    .campo {
      flex: 1;
      min-width: 0;
      min-height: var(--tap);
      max-height: 120px;
      resize: none;
      padding: 11px 12px;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--ink);
      font: inherit;
      font-size: var(--fs-body);
      line-height: 1.4;
    }
    .campo::placeholder { color: var(--ink-2); opacity: 1; }
    .barra:focus-within { box-shadow: 0 0 0 1.5px var(--orange-500), var(--shadow-card); }
    .enviar {
      flex: none;
      display: grid;
      place-items: center;
      width: var(--tap);
      height: var(--tap);
      border-radius: 50%;
      background: var(--orange-500);
      color: #fff;
      transition: background-color var(--t-fast) var(--ease-out), transform var(--t-fast) var(--ease-out);
    }
    .enviar:hover:not(:disabled) { background: var(--tint-press); }
    .enviar:active:not(:disabled) { transform: scale(0.96); }
    .enviar:disabled { opacity: 0.45; cursor: not-allowed; }
    .dica { margin: 0; color: var(--bad); font-size: var(--fs-caption); }
  `,
  template: `
    <div class="chat">
      <header class="cab">
        <a class="voltar" [routerLink]="rotas.link('conversas')" aria-label="Voltar para as conversas"><hh-icon nome="chevron-left" /></a>
        <span class="avatar" aria-hidden="true">{{ inicial() }}</span>
        <span class="cab__texto">
          <span class="cab__nome">{{ titulo() }}</span>
          <span class="cab__sub">{{ subtitulo() }}</span>
        </span>
      </header>

      @if (bot(); as estado) {
        <div class="banner aviso" role="status">
          @if (estado.humanoAtivo) {
            <span>Bot em pausa para este cliente@if (estado.ateEm) { até {{ horaBot(estado.ateEm) }}}</span>
            <button type="button" class="btn aviso__botao" [disabled]="reativando() || enviando()" (click)="reativarBot()">
              {{ reativando() ? 'Reativando…' : 'Reativar bot' }}
            </button>
          } @else {
            <span>Bot ligado para este cliente</span>
          }
        </div>
      }
      @if (erroBot()) { <p class="banner banner--bad erro" role="alert">{{ erroBot() }}</p> }

      @if (!carregado()) {
        <div class="vazio-chat" aria-busy="true">Carregando conversa…</div>
      } @else {
        <div #fio class="fio" (scroll)="aoRolar()" [attr.aria-label]="'Mensagens com ' + titulo()" role="log" aria-live="polite">
          @if (temMais()) {
            <button type="button" class="carregar-antes" [disabled]="carregandoAntigas()" (click)="carregarAntigas()">
              {{ carregandoAntigas() ? 'Carregando…' : 'Carregar mensagens anteriores' }}
            </button>
          }
          @if (!itens().length && !erro()) {
            <div class="vazio-chat">Nenhuma mensagem ainda. Mande a primeira abaixo.</div>
          }
          @for (item of itens(); track item.chave) {
            @if (item.kind === 'dia') {
              <div class="dia">{{ item.rotulo }}</div>
            } @else {
              <div class="msg" [class.msg--saida]="item.saida" [class.msg--entrada]="!item.saida">
                <div
                  class="bolha"
                  [class.bolha--saida]="item.saida"
                  [class.bolha--entrada]="!item.saida"
                  [class.bolha--auto]="!!item.selo"
                  [attr.data-direcao]="item.saida ? 'saida' : 'entrada'"
                >
                  @if (item.selo) { <span class="selo">{{ item.selo }}</span> }
                  <span class="texto">{{ item.m.texto }}</span>
                </div>
                <span class="meta" [class.meta--lida]="item.saida && item.m.status === 'LIDA'" [class.meta--falhou]="item.m.status === 'FALHOU'">
                  <time [attr.datetime]="item.m.em">{{ item.hora }}</time>
                  @if (item.saida) {
                    @switch (item.m.status) {
                      @case ('NA_FILA') {
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                        Na fila
                      }
                      @case ('ENVIADA') {
                        <svg width="12" height="11" viewBox="0 0 12 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 5.5 4.5 9 11 2" /></svg>
                        Enviada
                      }
                      @case ('ENTREGUE') {
                        <svg width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 5.5 4.5 9 11 2" /><path d="M5 5.5 8.5 9 15 2" /></svg>
                        Entregue
                      }
                      @case ('LIDA') {
                        <svg width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 5.5 4.5 9 11 2" /><path d="M5 5.5 8.5 9 15 2" /></svg>
                        Lida
                      }
                      @case ('FALHOU') {
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 7v6M12 16.5v.5" /></svg>
                        Falhou{{ item.m.erro ? ': ' + item.m.erro : '' }}
                      }
                    }
                  }
                </span>
              </div>
            }
          }
        </div>

        @if (erro()) { <p class="banner banner--bad erro" role="alert">{{ erro() }}</p> }
        @if (excedeu()) { <p class="dica" role="alert">Mensagem com mais de {{ limiteTexto }} caracteres. Encurte para enviar.</p> }

        <div class="barra">
          <textarea
            #campo
            class="campo"
            rows="1"
            aria-label="Mensagem para o cliente"
            placeholder="Escreva uma mensagem"
            [value]="texto()"
            (input)="digitar($event)"
            (keydown)="teclar($event)"
          ></textarea>
          <button type="button" class="enviar" aria-label="Enviar mensagem" [disabled]="!podeEnviar()" (click)="enviar()">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 20.5 21.5 12 3 3.5v6.6l12 1.9-12 1.9z" /></svg>
          </button>
        </div>
      }
    </div>
  `,
})
export class ConversaPage implements OnInit, AfterViewInit {
  protected readonly rotas = inject(PainelRotas);
  private readonly api = inject(Api);
  private readonly salaoStore = inject(EstabelecimentoStore);
  private readonly injector = inject(Injector);
  private readonly naoLidasStore = inject(NaoLidasStore);

  readonly telefone = input.required<string>();
  protected readonly limiteTexto = LIMITE_TEXTO;

  private readonly fio = viewChild<ElementRef<HTMLElement>>('fio');
  private readonly campo = viewChild<ElementRef<HTMLTextAreaElement>>('campo');

  protected readonly mensagens = signal<MensagemChatDto[]>([]);
  protected readonly carregado = signal(false);
  protected readonly temMais = signal(false);
  protected readonly carregandoAntigas = signal(false);
  protected readonly erro = signal('');
  protected readonly bot = signal<BotConversaDto | null>(null);
  protected readonly erroBot = signal('');
  protected readonly reativando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly texto = signal('');
  /** Vem da tela que abriu a conversa (lista ou agendamento) pelo estado da navegação; link direto mostra o telefone. */
  protected readonly nome = signal<string | null>(
    (inject(Router).currentNavigation()?.extras.state?.['nome'] as string | null | undefined) ?? null,
  );

  /** Não lidas desta conversa, vindas da lista pelo estado da navegação (link direto: 0, a pílula corrige no ciclo). */
  private readonly naoLidasAoAbrir = (inject(Router).currentNavigation()?.extras.state?.['naoLidas'] as number | undefined) ?? 0;

  private readonly fuso = computed(() => this.salaoStore.dados()?.fusoHorario ?? 'America/Sao_Paulo');
  protected readonly titulo = computed(() => this.nome() ?? formatarWhatsapp(this.telefone()));
  protected readonly subtitulo = computed(() => (this.nome() ? formatarWhatsapp(this.telefone()) : 'WhatsApp do cliente'));
  protected readonly inicial = computed(() => (this.nome() ?? '').trim().charAt(0).toUpperCase() || '#');
  protected readonly excedeu = computed(() => this.texto().trim().length > LIMITE_TEXTO);
  protected readonly podeEnviar = computed(() => {
    const t = this.texto().trim();
    return t.length > 0 && t.length <= LIMITE_TEXTO && !this.enviando() && !this.reativando();
  });

  /** Lista pronta para o template: separador de dia + balões. Mensagens automáticas ganham selo. */
  protected readonly itens = computed<Item[]>(() => {
    const fuso = this.fuso();
    const hoje = hojeNoFuso(fuso);
    const saida: Item[] = [];
    let diaAnterior = '';
    for (const m of this.mensagens()) {
      const dia = dataDoInstante(m.em, fuso);
      if (dia !== diaAnterior) {
        saida.push({ kind: 'dia', chave: `dia:${dia}`, rotulo: rotuloDoDia(dia, hoje) });
        diaAnterior = dia;
      }
      const enviada = m.direcao === 'ENVIADA';
      saida.push({
        kind: 'msg',
        chave: m.id,
        m,
        hora: horaDoInstante(m.em, fuso),
        saida: enviada,
        selo: enviada && m.tipo !== 'MANUAL' ? (SELO_AUTOMATICO[m.tipo] ?? 'Automática') : null,
      });
    }
    return saida;
  });

  private buscando = false;
  private versaoBot = 0;
  private erroDeCarga = false;
  private colado = true;
  private temporizador?: ReturnType<typeof setInterval>;
  /** Mensagens que chegaram (ou já estavam) enquanto a aba estava oculta: viram lidas quando a aba voltar. */
  private leituraPendente = false;
  private naoLidasPendentes = 0;
  private readonly aoMudarAba = (): void => {
    if (document.visibilityState === 'visible') {
      if (this.leituraPendente) this.marcarLida(0);
      void this.atualizar();
      this.ligarAtualizacao();
    } else {
      this.desligarAtualizacao();
    }
  };

  constructor() {
    // O campo só existe depois da primeira carga: foca quando ele aparece.
    effect(() => this.campo()?.nativeElement.focus());
    document.addEventListener('visibilitychange', this.aoMudarAba);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', this.aoMudarAba);
      this.desligarAtualizacao();
    });
  }

  ngOnInit(): void {
    void this.carregarInicio();
  }

  ngAfterViewInit(): void {
    this.ligarAtualizacao();
  }

  protected digitar(evento: Event): void {
    const campo = evento.target as HTMLTextAreaElement;
    this.texto.set(campo.value);
    campo.style.height = 'auto'; // cresce com as linhas (até o max-height do CSS)
    campo.style.height = `${campo.scrollHeight}px`;
  }

  /** Enter envia; Shift+Enter quebra a linha. */
  protected teclar(evento: KeyboardEvent): void {
    if (evento.key !== 'Enter' || evento.shiftKey || evento.isComposing) return;
    evento.preventDefault();
    void this.enviar();
  }

  protected aoRolar(): void {
    const el = this.fio()?.nativeElement;
    if (!el) return;
    this.colado = el.scrollHeight - el.scrollTop - el.clientHeight < MARGEM_FIM;
  }

  protected async enviar(): Promise<void> {
    const texto = this.texto().trim();
    if (!texto || texto.length > LIMITE_TEXTO || this.enviando() || this.reativando()) return;
    this.enviando.set(true);
    this.erro.set('');
    try {
      const criada = await this.api.post<MensagemChatDto>(this.caminho() + '/mensagens', { texto });
      this.mensagens.set(this.mesclar([criada]));
      this.texto.set('');
      const campo = this.campo()?.nativeElement;
      if (campo) {
        campo.value = '';
        campo.style.height = '';
      }
      this.colado = true;
      this.rolarParaFim();
      void this.atualizarBot();
    } catch (e) {
      this.erro.set(erroDeEnvio(e));
    } finally {
      this.enviando.set(false);
    }
  }

  protected async carregarAntigas(): Promise<void> {
    const antes = this.mensagens()[0]?.em;
    if (!antes || this.carregandoAntigas()) return;
    this.carregandoAntigas.set(true);
    const el = this.fio()?.nativeElement;
    const alturaAntes = el?.scrollHeight ?? 0;
    try {
      const pagina = await this.api.get<MensagemChatDto[]>(this.caminho(), { antes, limite: String(LIMITE) });
      this.mensagens.set(this.mesclar(pagina));
      this.temMais.set(pagina.length === LIMITE);
      this.colado = false;
      // Mantém o ponto de leitura: o conteúdo novo entra acima, então empurra a rolagem pelo que cresceu.
      afterNextRender(() => {
        const fio = this.fio()?.nativeElement;
        if (fio) fio.scrollTop += fio.scrollHeight - alturaAntes;
      }, { injector: this.injector });
    } catch (e) {
      this.erro.set(mensagemDeErro(e));
    } finally {
      this.carregandoAntigas.set(false);
    }
  }

  private caminho(): string {
    return `/conversas/${this.telefone()}`;
  }

  protected horaBot(iso: string): string {
    return horaDoInstante(iso, this.fuso());
  }

  protected async reativarBot(): Promise<void> {
    if (this.reativando() || this.enviando()) return;
    this.reativando.set(true);
    this.erroBot.set('');
    ++this.versaoBot; // invalida GET anterior, que poderia restaurar a pausa após o POST
    try {
      const estado = await this.api.post<BotConversaDto>(this.caminho() + '/bot/retomar');
      ++this.versaoBot;
      this.bot.set(estado);
    } catch (e) {
      this.erroBot.set(mensagemDeErro(e, 'Não foi possível reativar o bot. Tente novamente.'));
    } finally {
      this.reativando.set(false);
    }
  }

  private async atualizarBot(): Promise<void> {
    if (this.reativando()) return;
    const versao = ++this.versaoBot;
    try {
      const estado = await this.api.get<BotConversaDto>(this.caminho() + '/bot');
      if (versao === this.versaoBot) {
        this.bot.set(estado);
        if (this.erroBot() === 'Não foi possível consultar o estado do bot.') this.erroBot.set('');
      }
    } catch {
      if (versao === this.versaoBot && !this.bot()) this.erroBot.set('Não foi possível consultar o estado do bot.');
    }
  }

  /** Primeira carga: o fuso do salão e o histórico recente. */
  private async carregarInicio(): Promise<void> {
    try {
      await this.salaoStore.carregar();
    } catch {
      // sem o fuso do salão a hora usa o padrão
    }
    await this.atualizar(true);
    this.marcarLida(this.naoLidasAoAbrir);
  }

  /** Marca a conversa como lida (otimista na pílula; o servidor confirma). Só com a aba visível. */
  private marcarLida(naoLidas: number): void {
    if (document.visibilityState !== 'visible') {
      this.leituraPendente = true; // aba oculta: o dono não viu; marca quando ela voltar
      this.naoLidasPendentes += naoLidas;
      return;
    }
    const total = naoLidas + this.naoLidasPendentes;
    this.leituraPendente = false;
    this.naoLidasPendentes = 0;
    this.naoLidasStore.marcarComoLida(this.telefone(), total);
  }

  /** Busca as mensagens mais recentes e junta com o que já está na tela. Uma busca por vez. */
  private async atualizar(primeira = false): Promise<void> {
    if (this.buscando) return;
    this.buscando = true;
    void this.atualizarBot();
    try {
      const recentes = await this.api.get<MensagemChatDto[]>(this.caminho(), { limite: String(LIMITE) });
      const antes = this.mensagens().at(-1)?.id;
      // Chegaram LIMITE mensagens ou mais desde a última busca (aba oculta por horas): sobra um buraco no meio.
      // Sem nenhuma em comum com o que está na tela, recomeça só das recentes; as antigas voltam por "Carregar anteriores".
      const conhecidas = new Set(this.mensagens().map((m) => m.id));
      const comBuraco = recentes.length === LIMITE && conhecidas.size > 0 && !recentes.some((m) => conhecidas.has(m.id));
      // Recebida que ainda não estava na tela: chegou agora, o dono está vendo, então vira lida.
      const chegaram = primeira ? 0 : recentes.filter((m) => m.direcao === 'RECEBIDA' && !conhecidas.has(m.id)).length;
      this.mensagens.set(comBuraco ? recentes : this.mesclar(recentes));
      if (chegaram > 0) this.marcarLida(chegaram);
      if (primeira || comBuraco) this.temMais.set(recentes.length === LIMITE);
      if (this.erroDeCarga) {
        this.erro.set(''); // o aviso de envio (409/429) não some sozinho com a próxima busca
        this.erroDeCarga = false;
      }
      if (primeira || (this.colado && this.mensagens().at(-1)?.id !== antes)) this.rolarParaFim();
    } catch (e) {
      // na primeira carga a tela mostra o erro; depois disso uma falha de rede não apaga a conversa
      if (!this.mensagens().length) {
        this.erro.set(mensagemDeErro(e));
        this.erroDeCarga = true;
      }
    } finally {
      this.buscando = false;
      this.carregado.set(true);
    }
  }

  /** Junta as mensagens que chegaram com as já carregadas, sem duplicar e em ordem de `em`. */
  private mesclar(novas: MensagemChatDto[]): MensagemChatDto[] {
    const ids = new Set(novas.map((m) => m.id));
    return [...this.mensagens().filter((m) => !ids.has(m.id)), ...novas].sort((a, b) =>
      a.em < b.em ? -1 : a.em > b.em ? 1 : 0,
    );
  }

  private rolarParaFim(): void {
    afterNextRender(
      () => {
        const el = this.fio()?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight;
      },
      { injector: this.injector },
    );
  }

  private ligarAtualizacao(): void {
    if (this.temporizador || document.visibilityState !== 'visible') return;
    this.temporizador = setInterval(() => void this.atualizar(), INTERVALO_MS);
  }

  private desligarAtualizacao(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = undefined;
  }
}

/** 409 (WhatsApp desconectado) e 429 (anti duplo toque) trazem a frase certa da API: mostra ela. */
function erroDeEnvio(e: unknown): string {
  if (e instanceof HttpErrorResponse && (e.status === 409 || e.status === 429)) {
    const msg = e.error?.message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return mensagemDeErro(e, 'Não foi possível enviar. Tente de novo.');
}

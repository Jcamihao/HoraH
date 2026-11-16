import { ChangeDetectionStrategy, Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { LIMITE_NOS_FLUXO, type Fluxo, type NoFluxo, type TipoNo } from '@hora-h/shared';
import { IconComponent, type IconeNome } from '../../shared/icon.component';
import { ROTULO_TIPO_NO, desligar, errosDoNo, ligar, moverNo, motivoSemAtendente, removerNo, resumoNo } from './fluxo-editor';
import {
  ALTURA_CABECALHO_CARTAO,
  ALTURA_OPCAO_CARTAO,
  ALVO_SAIDA,
  cartaoEmPonto,
  caminhoLigacao,
  deslocamentoDaSeta,
  houveArrasto,
  limitesDoCanvas,
  ligacoesDoFluxo,
  pontoDeSaida,
  posicaoArrastada,
  saidasDoNo,
  tamanhoDoCartao,
  type Ponto,
} from './fluxo-layout';

const ROTULO_ADICIONAR: { tipo: TipoNo; rotulo: string }[] = [
  { tipo: 'menu', rotulo: 'Menu' },
  { tipo: 'mensagem', rotulo: 'Mensagem' },
  { tipo: 'agendar', rotulo: 'Agendar' },
  { tipo: 'meus', rotulo: 'Meus agendamentos' },
  { tipo: 'atendente', rotulo: 'Atendente' },
];

/** Gesto em andamento: arrastar um cartão (pelo cabeçalho) ou puxar uma saída. */
type Gesto =
  | { tipo: 'mover'; id: string; ponteiro: number; sx: number; sy: number; x0: number; y0: number; arrastavel: boolean; andou: boolean; x: number; y: number }
  | { tipo: 'saida'; origemId: string; indice: number | null; ponteiro: number; sx: number; sy: number; andou: boolean };

interface Ligando {
  origemId: string;
  indice: number | null;
}

interface CartaoVm {
  id: string;
  tipoNo: TipoNo;
  x: number;
  y: number;
  largura: number;
  altura: number;
  tipo: string;
  icone: IconeNome | null;
  titulo: string;
  corpo: string;
  opcoes: { rotulo: string; ligada: boolean }[];
  inicio: boolean;
  bloco: boolean;
  atendente: boolean;
  erro: string;
  aviso: string;
  selecionado: boolean;
  alvo: boolean;
  rotuloAcessivel: string;
}

interface SaidaVm {
  chave: string;
  origemId: string;
  indice: number | null;
  x: number;
  y: number;
  semDestino: boolean;
  ativa: boolean;
  rotulo: string;
}

interface LigacaoVm {
  chave: string;
  origemId: string;
  indice: number | null;
  destinoId: string;
  caminho: string;
  rotulo: string;
}

/** Nome curto de um nó (ou de uma opção do menu) para rótulos e textos de acessibilidade. */
function nomeCurto(no: NoFluxo | undefined, indice: number | null = null): string {
  if (!no) return 'nó que sumiu';
  if (no.tipo === 'menu' && indice !== null) return no.opcoes[indice]?.rotulo.trim() || '(sem rótulo)';
  if (no.tipo === 'agendar' || no.tipo === 'meus') return ROTULO_TIPO_NO[no.tipo];
  return resumoNo(no);
}

/** Captura o ponteiro no elemento que recebeu o pointerdown, para o arrasto continuar fora dele. Sem suporte: segue sem captura. */
function capturar(evento: PointerEvent): void {
  try {
    (evento.currentTarget as Element).setPointerCapture(evento.pointerId);
  } catch {
    // Ponteiro já liberado ou sintético: o gesto segue pelos eventos que chegarem.
  }
}

/**
 * Canvas do fluxo (desktop, ≥960px). Desenha os cartões em posição absoluta e as ligações em SVG.
 * Toda alteração sai como evento (`alterar`, `selecionar`, `adicionar`); o fluxo só é mudado pelo editor puro.
 * Arrasto: o cartão acompanha o ponteiro na tela e só vai ao serviço ao soltar (sem martelar o PUT).
 */
@Component({
  selector: 'app-fluxo-canvas',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; min-width: 0; }
    .barra { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px var(--gutter) 0; }
    .barra .btn { min-height: var(--tap); }
    .barra__rotulo { margin: 0 4px 0 0; color: var(--ink-2); font-size: var(--fs-small); }
    .dica { margin: 0; padding: 8px var(--gutter) 0; color: var(--ink-2); font-size: var(--fs-small); }
    .aviso { margin: 0; padding: 4px var(--gutter) 0; color: var(--ink); font-size: var(--fs-small); font-weight: 600; }
    .motivo { margin: 0; padding: 4px var(--gutter) 0; color: var(--bad); font-size: var(--fs-small); }
    .motivo-add { margin: 0; padding: 8px var(--gutter) 0; color: var(--ink-2); font-size: var(--fs-caption); }
    .area {
      position: relative;
      height: min(72vh, 720px);
      min-height: 480px;
      margin-top: 12px;
      overflow: auto;
      border-top: 1px solid var(--sep);
    }
    .tela {
      position: relative;
      user-select: none;
      background-color: var(--bg);
      background-image: radial-gradient(var(--sep-strong) 1.2px, transparent 1.2px);
      background-size: 24px 24px;
    }
    .tela:focus-visible { outline: 2px solid var(--tint); outline-offset: -2px; }
    .ligacoes { position: absolute; top: 0; left: 0; overflow: visible; pointer-events: none; }
    .ligacao-area { fill: none; stroke: transparent; stroke-width: 16px; pointer-events: stroke; cursor: pointer; outline: none; }
    .ligacao-visivel { fill: none; stroke: var(--ink-2); stroke-width: 2px; pointer-events: none; }
    .ligacao:hover .ligacao-visivel,
    .ligacao:focus-within .ligacao-visivel { stroke: var(--tint); stroke-width: 3px; }
    .ligacao-area:focus-visible { stroke: var(--tint); stroke-opacity: 0.25; }
    .seta { fill: var(--ink-2); }
    .previa { fill: none; stroke: var(--tint); stroke-width: 2px; stroke-dasharray: 6 6; pointer-events: none; }
    .cartao {
      position: absolute;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      background: var(--surface);
      border-radius: var(--r-md);
      box-shadow: var(--shadow-card);
      user-select: none;
      outline: none;
    }
    .cartao:focus-visible,
    .cartao--selecionado { outline: 2px solid var(--tint); outline-offset: 2px; }
    .cartao--bloco { background: var(--tint-bg); }
    .cartao--atendente { background: var(--wait-bg); box-shadow: var(--shadow-card), inset 3px 0 0 var(--wait); }
    .cartao--erro { box-shadow: var(--shadow-card), inset 0 0 0 2px var(--bad); }
    .cartao--alvo { outline: 2px dashed var(--tint); outline-offset: 3px; }
    .cartao__cab {
      flex: none;
      box-sizing: border-box;
      height: ${ALTURA_CABECALHO_CARTAO}px;
      padding: 8px 12px 0;
      display: grid;
      align-content: start;
      gap: 2px;
      min-width: 0;
      cursor: grab;
      touch-action: none;
    }
    .cartao__cab:active { cursor: grabbing; }
    .cartao__linha { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .cartao__linha .kicker { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cartao__titulo { font-weight: 600; font-size: var(--fs-small); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .cartao__corpo { flex: 1 1 auto; min-height: 0; overflow: hidden; }
    .cartao__texto {
      margin: 0;
      padding: 0 12px;
      color: var(--ink-2);
      font-size: var(--fs-small);
      line-height: 1.35;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .opcao {
      box-sizing: border-box;
      height: ${ALTURA_OPCAO_CARTAO}px;
      padding: 0 24px 0 12px;
      display: flex;
      align-items: center;
      font-size: var(--fs-small);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .opcao--sem { color: var(--bad); }
    .selo {
      display: inline-block;
      flex: none;
      padding: 0 8px;
      border-radius: var(--r-ctl);
      font-size: var(--fs-caption);
      font-weight: 600;
      line-height: 18px;
      background: var(--sage-100);
      color: var(--ink-2);
      white-space: nowrap;
    }
    .selo--ok { background: var(--ok-bg); color: var(--ok); }
    .selo--aviso { background: var(--wait-bg); color: var(--wait); }
    .saida {
      position: absolute;
      box-sizing: border-box;
      width: ${ALVO_SAIDA}px;
      height: ${ALVO_SAIDA}px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      cursor: crosshair;
      touch-action: none;
      outline: none;
    }
    .saida:focus-visible { outline: 2px solid var(--tint); }
    .saida__ponto {
      width: 12px;
      height: 12px;
      box-sizing: border-box;
      border-radius: 50%;
      background: var(--surface);
      border: 2px solid var(--ink-2);
    }
    .saida--sem .saida__ponto { border-style: dashed; border-color: var(--bad); }
    .saida--ativa .saida__ponto { background: var(--tint); border-color: var(--tint); }
  `,
  template: `
    <div class="barra">
      <span class="barra__rotulo">Adicionar:</span>
      @for (op of opcoesAdicionar(); track op.tipo) {
        <button type="button" class="btn" [disabled]="op.bloqueado" (click)="adicionar.emit(op.tipo)">{{ op.rotulo }}</button>
      }
    </div>
    @if (motivoAtendente(); as motivo) { <p class="motivo-add">{{ motivo }}</p> }
    <p class="dica">{{ dica() }}</p>
    @if (aviso()) { <p class="aviso" role="status">{{ aviso() }}</p> }
    @if (motivoSelecionado()) { <p class="motivo" role="status">Erro neste nó: {{ motivoSelecionado() }}</p> }

    <div class="area" role="region" aria-label="Desenho do fluxo">
      <div
        #tela
        class="tela"
        tabindex="-1"
        [style.width.px]="tamanho().largura"
        [style.height.px]="tamanho().altura"
        (pointerdown)="fundoDown($event)"
        (pointermove)="moverPonteiro($event)"
        (keydown)="teclaTela($event)"
      >
        <svg class="ligacoes" role="group" aria-label="Ligações do fluxo" [attr.width]="tamanho().largura" [attr.height]="tamanho().altura">
          <defs>
            <marker id="seta-ligacao" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse">
              <path class="seta" d="M0,0 L10,5 L0,10 z" />
            </marker>
          </defs>
          @for (l of ligacoes(); track l.chave) {
            <g class="ligacao">
              <path
                class="ligacao-area"
                role="button"
                tabindex="0"
                [attr.d]="l.caminho"
                [attr.aria-label]="l.rotulo"
                (click)="removerLigacao(l)"
                (keydown)="teclaLigacao($event, l)"
              />
              <path class="ligacao-visivel" [attr.d]="l.caminho" marker-end="url(#seta-ligacao)" />
            </g>
          }
          @if (previa(); as d) { <path class="previa" [attr.d]="d" /> }
        </svg>

        @for (c of cartoes(); track c.id) {
          <div
            class="cartao"
            role="button"
            tabindex="0"
            [class.cartao--bloco]="c.bloco"
            [class.cartao--atendente]="c.atendente"
            [class.cartao--erro]="!!c.erro"
            [class.cartao--selecionado]="c.selecionado"
            [class.cartao--alvo]="c.alvo"
            [style.left.px]="c.x"
            [style.top.px]="c.y"
            [style.width.px]="c.largura"
            [style.height.px]="c.altura"
            [attr.aria-label]="c.rotuloAcessivel"
            [attr.title]="c.erro || null"
            (pointerdown)="cartaoDown($event, c.id)"
            (pointerup)="soltarCartao($event, c.id)"
            (pointercancel)="cancelarGesto()"
            (lostpointercapture)="perderCaptura($event)"
            (keydown)="teclaCartao($event, c.id)"
          >
            <div class="cartao__cab">
              <span class="cartao__linha">
                @if (c.icone) { <hh-icon [nome]="c.icone" /> }
                <span class="kicker">{{ c.tipo }}</span>
                @if (c.inicio) { <span class="selo selo--ok">Início</span> }
                @if (c.atendente) { <span class="selo selo--aviso">Pede atendente</span> }
                @if (c.aviso) { <span class="selo selo--aviso">Inacessível</span> }
              </span>
              <span class="cartao__titulo">{{ c.titulo }}</span>
            </div>
            <div class="cartao__corpo">
              @if (c.tipoNo === 'menu') {
                @for (op of c.opcoes; track $index) {
                  <div class="opcao" [class.opcao--sem]="!op.ligada">{{ $index + 1 }}) {{ op.rotulo }}</div>
                }
              } @else {
                <p class="cartao__texto">{{ c.corpo }}</p>
              }
            </div>
          </div>
        }

        @for (s of saidas(); track s.chave) {
          <div
            class="saida"
            role="button"
            tabindex="0"
            [class.saida--sem]="s.semDestino"
            [class.saida--ativa]="s.ativa"
            [style.left.px]="s.x - metadeAlvo"
            [style.top.px]="s.y - metadeAlvo"
            [attr.aria-label]="s.rotulo"
            [attr.aria-pressed]="s.ativa"
            (pointerdown)="saidaDown($event, s)"
            (pointerup)="saidaSolta($event, s)"
            (pointercancel)="cancelarGesto()"
            (lostpointercapture)="perderCaptura($event)"
            (keydown.enter)="teclaSaida($event, s)"
            (keydown.space)="teclaSaida($event, s)"
          >
            <span class="saida__ponto"></span>
          </div>
        }
      </div>
    </div>
  `,
})
export class FluxoCanvasComponent {
  readonly fluxo = input.required<Fluxo>();
  readonly erros = input<string[]>([]);
  readonly avisos = input<string[]>([]);
  readonly selecionadoId = input<string | null>(null);

  readonly selecionar = output<string | null>();
  readonly alterar = output<Fluxo>();
  readonly adicionar = output<TipoNo>();

  protected readonly metadeAlvo = ALVO_SAIDA / 2;

  private readonly tela = viewChild.required<ElementRef<HTMLElement>>('tela');

  protected readonly gesto = signal<Gesto | null>(null);
  protected readonly ligando = signal<Ligando | null>(null);
  /** Ponteiro em coordenadas do canvas: só para desenhar a linha de prévia enquanto liga. */
  protected readonly cursor = signal<Ponto | null>(null);
  protected readonly aviso = signal('');

  /** Nós como ficam na tela: durante o arrasto, o cartão que está sendo movido aparece na posição do ponteiro. */
  protected readonly nosNaTela = computed<NoFluxo[]>(() => {
    const g = this.gesto();
    const nos = this.fluxo().nos;
    if (g?.tipo !== 'mover' || !g.andou) return nos;
    return nos.map((no) => (no.id === g.id ? ({ ...no, x: g.x, y: g.y } as NoFluxo) : no));
  });

  protected readonly tamanho = computed(() => limitesDoCanvas(this.nosNaTela()));

  protected readonly cartoes = computed<CartaoVm[]>(() => {
    const erros = this.erros();
    const avisos = this.avisos();
    const selecionado = this.selecionadoId();
    const alvo = this.ligando() !== null;
    const { inicio } = this.fluxo();
    const ids = new Set(this.nosNaTela().map((n) => n.id));
    const porId = new Map(this.nosNaTela().map((n) => [n.id, n]));
    return this.nosNaTela().map((no): CartaoVm => {
      const t = tamanhoDoCartao(no);
      const erro = errosDoNo(erros, no.id)[0] ?? '';
      const aviso = errosDoNo(avisos, no.id)[0] ?? '';
      const base = {
        id: no.id,
        tipoNo: no.tipo,
        x: no.x,
        y: no.y,
        largura: t.largura,
        altura: t.altura,
        tipo: ROTULO_TIPO_NO[no.tipo],
        inicio: no.id === inicio,
        erro,
        aviso,
        selecionado: selecionado === no.id,
        alvo,
      };
      if (no.tipo === 'menu') {
        const titulo = resumoNo(no);
        return {
          ...base,
          icone: null,
          titulo,
          corpo: '',
          opcoes: no.opcoes.map((op) => ({ rotulo: nomeCurto(no, no.opcoes.indexOf(op)), ligada: ids.has(op.destino) })),
          bloco: false,
          atendente: false,
          rotuloAcessivel: `Menu${base.inicio ? ', início' : ''}: ${titulo}.${erro ? ` Erro: ${erro}.` : ''}${aviso ? ` ${aviso}` : ''}`,
        };
      }
      if (no.tipo === 'mensagem') {
        const corpo = no.destino === null ? 'Termina o atendimento.' : ids.has(no.destino) ? `Depois: ${nomeCurto(porId.get(no.destino))}` : 'Destino ausente.';
        const titulo = resumoNo(no);
        return {
          ...base,
          icone: null,
          titulo,
          corpo,
          opcoes: [],
          bloco: false,
          atendente: false,
          rotuloAcessivel: `Mensagem${base.inicio ? ', início' : ''}: ${titulo}. ${corpo}${erro ? ` Erro: ${erro}.` : ''}${aviso ? ` ${aviso}` : ''}`,
        };
      }
      if (no.tipo === 'atendente') {
        const titulo = resumoNo(no);
        return {
          ...base,
          icone: 'users',
          // Curto de propósito: o selo "Pede atendente" divide a linha e o rótulo longo era cortado.
          tipo: 'Atendente',
          titulo,
          corpo: 'O bot fica calado e a equipe é avisada.',
          opcoes: [],
          bloco: false,
          atendente: true,
          rotuloAcessivel: `Falar com atendente${base.inicio ? ', início' : ''}: ${titulo}. O bot fica calado e a equipe é avisada.${erro ? ` Erro: ${erro}.` : ''}${aviso ? ` ${aviso}` : ''}`,
        };
      }
      const icone: IconeNome = no.tipo === 'agendar' ? 'calendar' : 'person';
      const corpo = resumoNo(no);
      return {
        ...base,
        icone,
        titulo: 'Bloco pronto',
        corpo,
        opcoes: [],
        bloco: true,
        atendente: false,
        rotuloAcessivel: `${ROTULO_TIPO_NO[no.tipo]}, bloco pronto. ${corpo}${erro ? ` Erro: ${erro}.` : ''}${aviso ? ` ${aviso}` : ''}`,
      };
    });
  });

  /** Um ponto de saída por opção do menu e um para a mensagem. Blocos prontos não têm saída. */
  protected readonly saidas = computed<SaidaVm[]>(() => {
    const nos = this.nosNaTela();
    const ids = new Set(nos.map((n) => n.id));
    const ligando = this.ligando();
    return nos.flatMap((no) =>
      saidasDoNo(no).map((s): SaidaVm => {
        const p = pontoDeSaida(no, s.indice);
        return {
          chave: `${no.id}#${s.indice ?? 'msg'}`,
          origemId: no.id,
          indice: s.indice,
          x: p.x,
          y: p.y,
          semDestino: !s.destino || !ids.has(s.destino),
          ativa: ligando?.origemId === no.id && ligando.indice === s.indice,
          rotulo:
            s.indice === null
              ? 'Saída da mensagem. Clique e depois escolha o cartão de destino'
              : `Saída da opção ${s.indice + 1}, ${nomeCurto(no, s.indice)}. Clique e depois escolha o cartão de destino`,
        };
      }),
    );
  });

  protected readonly ligacoes = computed<LigacaoVm[]>(() => {
    const nos = this.nosNaTela();
    const porId = new Map(nos.map((n) => [n.id, n]));
    return ligacoesDoFluxo(nos).map((l) => ({
      chave: l.chave,
      origemId: l.origemId,
      indice: l.indice,
      destinoId: l.destinoId,
      caminho: l.caminho,
      rotulo: `Ligação de ${nomeCurto(porId.get(l.origemId), l.indice)} para ${nomeCurto(porId.get(l.destinoId))}. Enter ou Delete remove.`,
    }));
  });

  /** Linha de prévia: da saída que está sendo ligada até o ponteiro. */
  protected readonly previa = computed<string | null>(() => {
    const g = this.gesto();
    const origem = g?.tipo === 'saida' ? { origemId: g.origemId, indice: g.indice } : this.ligando();
    const p = this.cursor();
    if (!origem || !p) return null;
    const no = this.nosNaTela().find((n) => n.id === origem.origemId);
    if (!no) return null;
    return caminhoLigacao(pontoDeSaida(no, origem.indice), p);
  });

  protected readonly motivoSelecionado = computed(() => {
    const id = this.selecionadoId();
    return id ? (errosDoNo(this.erros(), id)[0] ?? '') : '';
  });

  protected readonly dica = computed(() =>
    this.ligando()
      ? 'Escolha o cartão de destino. Esc cancela.'
      : 'Arraste pelo cabeçalho para mover. Clique numa saída (o ponto) e depois no cartão de destino para ligar. Clique numa ligação para remover.',
  );

  protected readonly opcoesAdicionar = computed(() => {
    const nos = this.fluxo().nos;
    const cheio = nos.length >= LIMITE_NOS_FLUXO;
    return ROTULO_ADICIONAR.map((op) => {
      const jaExiste = (op.tipo === 'agendar' || op.tipo === 'meus' || op.tipo === 'atendente') && nos.some((n) => n.tipo === op.tipo);
      return { ...op, bloqueado: cheio || jaExiste };
    });
  });

  /** Motivo visível quando "Atendente" está desligado (não só no tooltip). Aparece mesmo com o fluxo cheio: aqui não há outra mensagem de limite. */
  protected readonly motivoAtendente = computed(() => motivoSemAtendente(this.fluxo()));

  // ------------------------------------------------------------ ponteiro

  protected cartaoDown(evento: PointerEvent, id: string): void {
    if (evento.button !== 0) return;
    const no = this.fluxo().nos.find((n) => n.id === id);
    if (!no) return;
    // Só o cabeçalho arrasta; no corpo, o gesto vira clique (selecionar, ou concluir uma ligação).
    const arrastavel = (evento.target as Element).closest('.cartao__cab') !== null;
    capturar(evento);
    this.gesto.set({
      tipo: 'mover',
      id,
      ponteiro: evento.pointerId,
      sx: evento.clientX,
      sy: evento.clientY,
      x0: no.x,
      y0: no.y,
      arrastavel,
      andou: false,
      x: no.x,
      y: no.y,
    });
  }

  /** Movimento do ponteiro, lido no canvas (os eventos de cartão e saída sobem até aqui). */
  protected moverPonteiro(evento: PointerEvent): void {
    const g = this.gesto();
    if (g && g.ponteiro === evento.pointerId) {
      const dx = evento.clientX - g.sx;
      const dy = evento.clientY - g.sy;
      if (g.tipo === 'mover' && g.arrastavel && (g.andou || houveArrasto(dx, dy))) {
        const p = posicaoArrastada(g.x0, g.y0, dx, dy);
        this.gesto.set({ ...g, andou: true, x: p.x, y: p.y });
      } else if (g.tipo === 'saida' && (g.andou || houveArrasto(dx, dy))) {
        this.gesto.set({ ...g, andou: true });
      }
    }
    if (this.ligando() || this.gesto()?.tipo === 'saida') this.cursor.set(this.pontoNoTela(evento));
  }

  protected soltarCartao(evento: PointerEvent, id: string): void {
    const g = this.gesto();
    if (g?.tipo !== 'mover' || g.id !== id || g.ponteiro !== evento.pointerId) return;
    this.gesto.set(null);
    if (g.andou) {
      this.gravarPosicao(id, g.x, g.y);
      return;
    }
    const ligando = this.ligando();
    if (ligando) {
      this.completarLigacao(ligando.origemId, ligando.indice, id);
      return;
    }
    this.selecionar.emit(id);
  }

  protected saidaDown(evento: PointerEvent, s: SaidaVm): void {
    if (evento.button !== 0) return;
    capturar(evento);
    this.gesto.set({
      tipo: 'saida',
      origemId: s.origemId,
      indice: s.indice,
      ponteiro: evento.pointerId,
      sx: evento.clientX,
      sy: evento.clientY,
      andou: false,
    });
    this.cursor.set(this.pontoNoTela(evento));
  }

  /** Soltar sem arrastar = clique (entra ou sai do modo ligar). Arrastou e soltou sobre um cartão = liga. */
  protected saidaSolta(evento: PointerEvent, s: SaidaVm): void {
    const g = this.gesto();
    if (g?.tipo !== 'saida' || g.ponteiro !== evento.pointerId) return;
    this.gesto.set(null);
    this.cursor.set(null);
    if (!g.andou) {
      this.alternarLigacao(s.origemId, s.indice);
      return;
    }
    const destino = cartaoEmPonto(this.nosNaTela(), this.pontoNoTela(evento));
    if (!destino) {
      this.aviso.set('Solte sobre um cartão para ligar.');
      return;
    }
    this.completarLigacao(s.origemId, s.indice, destino.id);
  }

  protected fundoDown(evento: PointerEvent): void {
    if (evento.target === evento.currentTarget && this.ligando()) this.cancelarLigacao('Ligação cancelada.');
  }

  /** Captura perdida sem pointerup (ex.: o cartão saiu do DOM): encerra o gesto desse ponteiro para o cartão não ficar "preso". */
  protected perderCaptura(evento: PointerEvent): void {
    if (this.gesto()?.ponteiro === evento.pointerId) this.cancelarGesto();
  }

  protected cancelarGesto(): void {
    this.gesto.set(null);
    this.cursor.set(null);
  }

  // ------------------------------------------------------------ teclado

  protected teclaTela(evento: KeyboardEvent): void {
    if (evento.key !== 'Escape') return;
    if (this.ligando() || this.gesto()) {
      this.gesto.set(null);
      this.cancelarLigacao('Ligação cancelada.');
    }
  }

  protected teclaCartao(evento: KeyboardEvent, id: string): void {
    const no = this.fluxo().nos.find((n) => n.id === id);
    if (!no) return;
    const seta = deslocamentoDaSeta(evento.key);
    if (seta) {
      evento.preventDefault();
      const p = posicaoArrastada(no.x, no.y, seta.x, seta.y);
      this.gravarPosicao(id, p.x, p.y);
      return;
    }
    if (evento.key === 'Enter' || evento.key === ' ') {
      evento.preventDefault();
      const ligando = this.ligando();
      if (ligando) this.completarLigacao(ligando.origemId, ligando.indice, id);
      else this.selecionar.emit(id);
      return;
    }
    if (evento.key === 'Delete' || evento.key === 'Backspace') {
      evento.preventDefault();
      this.remover(id);
    }
  }

  protected teclaSaida(evento: Event, s: SaidaVm): void {
    evento.preventDefault();
    this.alternarLigacao(s.origemId, s.indice);
  }

  protected teclaLigacao(evento: KeyboardEvent, l: LigacaoVm): void {
    if (['Enter', ' ', 'Delete', 'Backspace'].includes(evento.key)) {
      evento.preventDefault();
      this.removerLigacao(l);
    }
  }

  // ------------------------------------------------------------ ações

  private pontoNoTela(evento: { clientX: number; clientY: number }): Ponto {
    const r = this.tela().nativeElement.getBoundingClientRect();
    return { x: evento.clientX - r.left, y: evento.clientY - r.top };
  }

  private gravarPosicao(id: string, x: number, y: number): void {
    const atual = this.fluxo().nos.find((n) => n.id === id);
    if (!atual || (atual.x === x && atual.y === y)) return;
    this.aviso.set('');
    this.alterar.emit(moverNo(this.fluxo(), id, x, y));
  }

  private alternarLigacao(origemId: string, indice: number | null): void {
    const atual = this.ligando();
    if (atual?.origemId === origemId && atual.indice === indice) {
      this.cancelarLigacao('Ligação cancelada.');
      return;
    }
    this.ligando.set({ origemId, indice });
    this.aviso.set('');
  }

  private cancelarLigacao(mensagem: string): void {
    this.ligando.set(null);
    this.cursor.set(null);
    this.aviso.set(mensagem);
  }

  private completarLigacao(origemId: string, indice: number | null, destinoId: string): void {
    const r = ligar(this.fluxo(), origemId, indice, destinoId);
    // Com erro (ex.: ligar a si mesmo) continua no modo ligar: o dono escolhe outro cartão.
    if (r.erro) {
      // Origem que sumiu (removida pelo painel): não há mais o que ligar, sai do modo.
      if (!this.fluxo().nos.some((n) => n.id === origemId)) this.cancelarLigacao(r.erro);
      else this.aviso.set(r.erro);
      return;
    }
    this.ligando.set(null);
    this.cursor.set(null);
    this.aviso.set('');
    this.alterar.emit(r.fluxo);
  }

  protected removerLigacao(l: LigacaoVm): void {
    const r = desligar(this.fluxo(), l.origemId, l.indice);
    if (r.erro) {
      this.aviso.set(r.erro);
      return;
    }
    this.aviso.set('');
    this.devolverFoco();
    this.alterar.emit(r.fluxo);
  }

  /** O elemento focado vai sumir (ligação ou cartão removido): o foco passa para o canvas, senão o teclado volta ao topo da página. */
  private devolverFoco(): void {
    this.tela().nativeElement.focus({ preventScroll: true });
  }

  private remover(id: string): void {
    const r = removerNo(this.fluxo(), id);
    if (r.erro) {
      this.aviso.set(r.erro);
      return;
    }
    this.aviso.set('');
    if (this.ligando()?.origemId === id) this.cancelarLigacao('');
    if (this.selecionadoId() === id) this.selecionar.emit(null);
    this.devolverFoco();
    this.alterar.emit(r.fluxo);
  }
}

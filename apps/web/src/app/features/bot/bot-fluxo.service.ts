import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { FLUXO_PADRAO, avisosFluxo, validarFluxo, type Fluxo, type FluxoBotRespostaDto } from '@hora-h/shared';
import { Api } from '../../core/api';
import { mensagemDeErro } from '../../core/errors';

/** Tempo sem digitar até o rascunho ser enviado. */
export const ATRASO_SALVAR_MS = 1500;

export interface SituacaoFluxo {
  temRascunho: boolean;
  publicadoEm: string | null;
  usandoPadrao: boolean;
}

const SITUACAO_INICIAL: SituacaoFluxo = { temRascunho: false, publicadoEm: null, usandoPadrao: true };
const MENSAGEM_RESTRITO = 'Sua assinatura está restrita: dá para ver o fluxo, mas não salvar nem publicar.';

/**
 * Estado do editor de fluxo do bot. O `fluxo` é o rascunho local (o que está na tela).
 * Salva sozinho com atraso; não salva enquanto houver erro de validação (o servidor recusaria).
 */
@Injectable({ providedIn: 'root' })
export class BotFluxoService {
  private readonly api = inject(Api);

  /** Rascunho local. Começa no padrão até o `carregar` responder. */
  readonly fluxo = signal<Fluxo>(structuredClone(FLUXO_PADRAO));
  readonly situacao = signal<SituacaoFluxo>(SITUACAO_INICIAL);
  readonly erros = computed(() => validarFluxo(this.fluxo()));
  readonly avisos = computed(() => (this.erros().length ? [] : avisosFluxo(this.fluxo())));
  /** Há alteração local que ainda não foi salva no servidor. */
  readonly sujo = signal(false);
  readonly carregando = signal(false);
  readonly carregado = signal(false);
  readonly salvando = signal(false);
  readonly publicando = signal(false);
  readonly mensagemErro = signal('');
  /** Assinatura restrita (402): só leitura. */
  readonly restrito = signal(false);

  /** Sobe a cada alteração local: uma resposta da API só troca o rascunho se ele não mudou desde o envio. */
  private versao = 0;
  private temporizador?: ReturnType<typeof setTimeout>;
  private emVoo: Promise<boolean> = Promise.resolve(true);

  async carregar(): Promise<void> {
    this.carregando.set(true);
    try {
      const dto = await this.api.get<FluxoBotRespostaDto>('/bot/fluxo');
      this.cancelarAgendamento();
      this.versao += 1;
      this.receber(dto, this.versao);
      this.restrito.set(false);
      this.carregado.set(true);
      this.mensagemErro.set('');
    } catch (e) {
      this.falhou(e, 'Não foi possível carregar o assistente. Tente de novo.');
    } finally {
      this.carregando.set(false);
    }
  }

  /** Troca o rascunho local e agenda o envio. */
  alterar(novo: Fluxo): void {
    this.fluxo.set(novo);
    this.versao += 1;
    this.sujo.set(true);
    this.cancelarAgendamento();
    this.temporizador = setTimeout(() => void this.salvar(), ATRASO_SALVAR_MS);
  }

  /**
   * Envia o rascunho se houver mudança. Devolve false se não deu (erro de validação, restrito ou falha de rede).
   * Chamadas seguidas entram em fila: uma PUT por vez.
   */
  salvar(): Promise<boolean> {
    const agora = this.emVoo.then(() => this.gravarRascunho());
    this.emVoo = agora.catch(() => false);
    return agora;
  }

  /** Publica o rascunho. Antes, salva o que estiver pendente. */
  async publicar(): Promise<boolean> {
    if (this.erros().length) return false;
    this.cancelarAgendamento();
    this.publicando.set(true);
    // A versão vem de ANTES do salvar: digitação feita enquanto salva/publica não pode ser trocada pela resposta.
    const versao = this.versao;
    try {
      if (!(await this.salvar())) return false;
      const dto = await this.api.post<FluxoBotRespostaDto>('/bot/fluxo/publicar');
      this.receber(dto, versao);
      this.mensagemErro.set('');
      return true;
    } catch (e) {
      this.falhou(e, 'Não foi possível publicar. Tente de novo.');
      return false;
    } finally {
      this.publicando.set(false);
    }
  }

  /** Apaga o rascunho e volta ao publicado. Quem chama confirma antes. */
  async descartar(): Promise<boolean> {
    return this.acao('/bot/fluxo/descartar', 'Não foi possível descartar as alterações. Tente de novo.');
  }

  /** Volta ao fluxo padrão. Quem chama confirma antes. */
  async voltarAoPadrao(): Promise<boolean> {
    return this.acao('/bot/fluxo/padrao', 'Não foi possível voltar ao padrão. Tente de novo.');
  }

  private async acao(caminho: string, padrao: string): Promise<boolean> {
    this.cancelarAgendamento();
    try {
      const versao = this.versao;
      const dto = await this.api.post<FluxoBotRespostaDto>(caminho);
      this.receber(dto, versao);
      this.mensagemErro.set('');
      return true;
    } catch (e) {
      this.falhou(e, padrao);
      return false;
    }
  }

  private async gravarRascunho(): Promise<boolean> {
    if (!this.sujo()) return true;
    if (this.restrito()) return false;
    if (this.erros().length) return false;
    const enviado = structuredClone(this.fluxo());
    const versao = this.versao;
    this.salvando.set(true);
    try {
      const dto = await this.api.put<FluxoBotRespostaDto>('/bot/fluxo', enviado);
      this.receber(dto, versao);
      this.mensagemErro.set('');
      return true;
    } catch (e) {
      this.falhou(e, 'Não foi possível salvar o rascunho. Tente de novo.');
      return false;
    } finally {
      this.salvando.set(false);
    }
  }

  /**
   * Aplica a resposta da API. A situação sempre entra. O fluxo só troca se ninguém mexeu nele
   * desde o envio: senão a digitação nova ficaria por cima e seria perdida.
   */
  private receber(dto: FluxoBotRespostaDto, versaoEnviada: number): void {
    this.situacao.set({ temRascunho: dto.temRascunho, publicadoEm: dto.publicadoEm, usandoPadrao: dto.usandoPadrao });
    if (versaoEnviada === this.versao) {
      this.fluxo.set(structuredClone(dto.fluxo));
      this.sujo.set(false);
    }
  }

  private falhou(e: unknown, padrao: string): void {
    if (e instanceof HttpErrorResponse && e.status === 402) {
      this.restrito.set(true);
      this.mensagemErro.set(MENSAGEM_RESTRITO);
      return;
    }
    this.mensagemErro.set(mensagemDeErro(e, padrao));
  }

  /** O dono saiu da tela sem salvar de propósito: o envio agendado não deve acontecer depois. */
  abandonarPendente(): void {
    this.cancelarAgendamento();
    this.versao += 1;
    this.sujo.set(false);
  }

  private cancelarAgendamento(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = undefined;
  }
}

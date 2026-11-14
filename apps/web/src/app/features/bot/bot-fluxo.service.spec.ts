import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { FLUXO_PADRAO, type Fluxo, type FluxoBotRespostaDto, type NoFluxo } from '@hora-h/shared';
import { Api } from '../../core/api';
import { ATRASO_SALVAR_MS, BotFluxoService } from './bot-fluxo.service';

function resposta(fluxo: Fluxo, extra: Partial<FluxoBotRespostaDto> = {}): FluxoBotRespostaDto {
  return { fluxo, temRascunho: true, publicadoEm: null, usandoPadrao: true, ...extra };
}

/** Deixa as promessas pendentes andarem (o serviço encadeia promessas depois do temporizador). */
async function drenar(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function comTextoMenu(texto: string): Fluxo {
  const f = structuredClone(FLUXO_PADRAO);
  (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).texto = texto;
  return f;
}

describe('BotFluxoService', () => {
  let servico: BotFluxoService;
  let api: jasmine.SpyObj<Api>;

  beforeEach(() => {
    jasmine.clock().install();
    api = jasmine.createSpyObj<Api>('Api', ['get', 'put', 'post']);
    api.get.and.resolveTo(resposta(FLUXO_PADRAO));
    api.put.and.callFake(((_c: string, corpo: unknown) => Promise.resolve(resposta(corpo as Fluxo, { temRascunho: true, usandoPadrao: false }))) as never);
    api.post.and.resolveTo(resposta(FLUXO_PADRAO, { publicadoEm: '2026-11-14T12:00:00.000Z', usandoPadrao: false }));
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: Api, useValue: api }],
    });
    servico = TestBed.inject(BotFluxoService);
  });

  afterEach(() => {
    jasmine.clock().uninstall();
  });

  it('carregar traz o fluxo e a situação do GET', async () => {
    await servico.carregar();
    expect(api.get).toHaveBeenCalledWith('/bot/fluxo');
    expect(servico.fluxo()).toEqual(FLUXO_PADRAO);
    expect(servico.carregado()).toBeTrue();
    expect(servico.situacao().usandoPadrao).toBeTrue();
  });

  it('salva com atraso: só depois de 1,5 s sem digitar, e uma vez só', async () => {
    expect(ATRASO_SALVAR_MS).toBe(1500);
    servico.alterar(comTextoMenu('a'));
    jasmine.clock().tick(1499);
    servico.alterar(comTextoMenu('ab'));
    jasmine.clock().tick(1499);
    expect(api.put).not.toHaveBeenCalled();
    jasmine.clock().tick(1);
    await drenar();
    expect(api.put).toHaveBeenCalledTimes(1);
    expect((api.put.calls.mostRecent().args[1] as Fluxo).nos[0]).toEqual(comTextoMenu('ab').nos[0]);
    expect(servico.sujo()).toBeFalse();
  });

  it('o corpo do PUT é uma cópia com só os campos do tipo Fluxo', async () => {
    const f = comTextoMenu('x');
    servico.alterar(f);
    jasmine.clock().tick(ATRASO_SALVAR_MS);
    await drenar();
    const enviado = api.put.calls.mostRecent().args[1] as Fluxo;
    expect(Object.keys(enviado).sort()).toEqual(['inicio', 'nos', 'versao']);
    expect(enviado).not.toBe(f);
  });

  it('não salva enquanto houver erro de validação; a situação fica sujo e os erros aparecem', async () => {
    const invalido = comTextoMenu('x');
    (invalido.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes = [];
    servico.alterar(invalido);
    jasmine.clock().tick(ATRASO_SALVAR_MS);
    await drenar();
    expect(api.put).not.toHaveBeenCalled();
    expect(servico.erros().length).toBeGreaterThan(0);
    expect(servico.sujo()).toBeTrue();
  });

  it('erro 400 do servidor vira mensagem e mantém o rascunho pendente', async () => {
    api.put.and.rejectWith(new HttpErrorResponse({ status: 400, error: { message: ['Nó "x": liga para um nó que não existe.'] } }));
    servico.alterar(comTextoMenu('y'));
    await servico.salvar();
    expect(servico.mensagemErro()).toBe('Nó "x": liga para um nó que não existe.');
    expect(servico.sujo()).toBeTrue();
    expect(servico.restrito()).toBeFalse();
  });

  it('402 marca o serviço como restrito e não tenta mais gravar', async () => {
    api.put.and.rejectWith(new HttpErrorResponse({ status: 402, error: { message: 'assinatura' } }));
    servico.alterar(comTextoMenu('y'));
    await servico.salvar();
    expect(servico.restrito()).toBeTrue();
    expect(servico.mensagemErro()).toContain('restrita');
    servico.alterar(comTextoMenu('z'));
    await servico.salvar();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('publicar fica bloqueado com erro de validação e não chama a API', async () => {
    const invalido = comTextoMenu('x');
    (invalido.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes = [];
    servico.alterar(invalido);
    expect(await servico.publicar()).toBeFalse();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('publicar salva o que estiver pendente antes de publicar', async () => {
    servico.alterar(comTextoMenu('pronto'));
    expect(await servico.publicar()).toBeTrue();
    expect(api.put).toHaveBeenCalledBefore(api.post);
    expect(api.post).toHaveBeenCalledWith('/bot/fluxo/publicar');
    expect(servico.situacao().publicadoEm).toBe('2026-11-14T12:00:00.000Z');
  });

  it('digitação feita enquanto o PUT voa não é apagada pela resposta', async () => {
    let liberar!: () => void;
    api.put.and.callFake(((_c: string, corpo: unknown) => new Promise<unknown>((resolve) => {
      liberar = () => resolve(resposta(corpo as Fluxo, { temRascunho: true, usandoPadrao: false }));
    })) as never);
    servico.alterar(comTextoMenu('primeiro'));
    jasmine.clock().tick(ATRASO_SALVAR_MS);
    await drenar();
    servico.alterar(comTextoMenu('segundo'));
    liberar();
    await drenar();
    expect((servico.fluxo().nos[0] as { texto: string }).texto).toBe('segundo');
    expect(servico.sujo()).toBeTrue();
  });

  it('digitação feita enquanto salva e publica não é apagada pela resposta do publicar', async () => {
    let liberarPut!: () => void;
    api.put.and.callFake(((_c: string, corpo: unknown) => new Promise<unknown>((resolve) => {
      liberarPut = () => resolve(resposta(corpo as Fluxo, { temRascunho: true, usandoPadrao: false }));
    })) as never);
    servico.alterar(comTextoMenu('a'));
    const publicando = servico.publicar();
    await drenar();
    servico.alterar(comTextoMenu('b'));
    liberarPut();
    await publicando;
    expect((servico.fluxo().nos[0] as { texto: string }).texto).toBe('b');
    expect(servico.sujo()).toBeTrue();
  });

  it('abandonar o pendente cancela o envio agendado e libera a saída', async () => {
    servico.alterar(comTextoMenu('x'));
    servico.abandonarPendente();
    jasmine.clock().tick(ATRASO_SALVAR_MS * 2);
    await drenar();
    expect(api.put).not.toHaveBeenCalled();
    expect(servico.sujo()).toBeFalse();
  });

  it('carregar de novo tira o estado restrito (a assinatura pode ter voltado)', async () => {
    servico.restrito.set(true);
    await servico.carregar();
    expect(servico.restrito()).toBeFalse();
  });

  it('descartar cancela o envio pendente e volta ao que o servidor devolve', async () => {
    servico.alterar(comTextoMenu('rascunho'));
    api.post.and.resolveTo(resposta(FLUXO_PADRAO, { usandoPadrao: true }));
    expect(await servico.descartar()).toBeTrue();
    expect(api.post).toHaveBeenCalledWith('/bot/fluxo/descartar');
    jasmine.clock().tick(ATRASO_SALVAR_MS);
    await drenar();
    expect(api.put).not.toHaveBeenCalled();
    expect(servico.fluxo()).toEqual(FLUXO_PADRAO);
  });

  it('voltar ao padrão chama a rota certa', async () => {
    await servico.voltarAoPadrao();
    expect(api.post).toHaveBeenCalledWith('/bot/fluxo/padrao');
  });

  it('avisos aparecem só sem erro: nó que ninguém alcança', () => {
    const f = structuredClone(FLUXO_PADRAO);
    f.nos.push({ id: 'solto', tipo: 'mensagem', x: 0, y: 0, texto: 'oi', destino: null });
    servico.fluxo.set(f);
    expect(servico.avisos().length).toBe(1);
    expect(servico.avisos()[0]).toContain('solto');
  });
});

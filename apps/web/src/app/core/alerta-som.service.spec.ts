import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertaSomService, FABRICA_AUDIO, type CursoresAlerta, type ModoAlerta } from './alerta-som.service';

/** Contexto de áudio falso: conta os osciladores (2 por som) e simula o estado suspenso/liberado. */
function contextoFalso(state: AudioContextState = 'running') {
  const osc = { type: '', frequency: { setValueAtTime: () => undefined }, connect: () => undefined, start: () => undefined, stop: () => undefined };
  const ganho = { gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }, connect: () => undefined };
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    createOscillator: jasmine.createSpy('createOscillator').and.returnValue(osc),
    createGain: jasmine.createSpy('createGain').and.returnValue(ganho),
    resume: jasmine.createSpy('resume').and.callFake(() => {
      ctx.state = 'running';
      return Promise.resolve();
    }),
  };
  return ctx;
}

const ANTES: CursoresAlerta = { ultimaEntradaEm: '2026-11-16T10:00:00.000Z', ultimoPedidoEm: '2026-11-16T10:00:00.000Z' };
const PEDIDO_NOVO: CursoresAlerta = { ultimaEntradaEm: '2026-11-16T10:00:00.000Z', ultimoPedidoEm: '2026-11-16T10:05:00.000Z' };
const ENTRADA_NOVA: CursoresAlerta = { ultimaEntradaEm: '2026-11-16T10:06:00.000Z', ultimoPedidoEm: '2026-11-16T10:00:00.000Z' };

describe('AlertaSomService', () => {
  let ctx: ReturnType<typeof contextoFalso>;

  function criar(modo: ModoAlerta | null, state: AudioContextState = 'running'): AlertaSomService {
    localStorage.clear();
    if (modo) localStorage.setItem('hh_aviso_sonoro', modo);
    ctx = contextoFalso(state);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: FABRICA_AUDIO, useValue: () => ctx }],
    });
    return TestBed.inject(AlertaSomService);
  }

  /** Cada som são 2 osciladores. */
  function sons(): number {
    return ctx.createOscillator.calls.count() / 2;
  }

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date('2026-11-16T12:00:00.000Z'));
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    localStorage.clear();
  });

  it('começa desligado sem nada salvo, e lê o modo guardado no aparelho', () => {
    expect(criar(null).modo()).toBe('desligado');
    expect(criar('todas').modo()).toBe('todas');
  });

  it('sem armazenamento (erro ao ler) fica desligado e não quebra', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('bloqueado');
    expect(criar(null).modo()).toBe('desligado');
  });

  it('definirModo grava no aparelho', () => {
    const s = criar(null);
    s.definirModo('pedido');
    expect(localStorage.getItem('hh_aviso_sonoro')).toBe('pedido');
  });

  it('a primeira resposta (antes nulo) só inicializa e nunca toca', () => {
    const s = criar('todas');
    s.aoAtualizar(null, PEDIDO_NOVO);
    expect(sons()).toBe(0);
  });

  it('no modo "pedido" toca quando o cursor de pedido sobe, e não toca só com entrada nova', () => {
    const s = criar('pedido');
    s.aoAtualizar(ANTES, ENTRADA_NOVA);
    expect(sons()).toBe(0);
    s.aoAtualizar(ANTES, PEDIDO_NOVO);
    expect(sons()).toBe(1);
  });

  it('no modo "todas" toca também com entrada nova', () => {
    const s = criar('todas');
    s.aoAtualizar(ANTES, ENTRADA_NOVA);
    expect(sons()).toBe(1);
  });

  it('no modo desligado nunca toca', () => {
    const s = criar('desligado');
    s.aoAtualizar(ANTES, PEDIDO_NOVO);
    s.aoAtualizar(ANTES, ENTRADA_NOVA);
    expect(sons()).toBe(0);
  });

  it('um som por chamada e no mínimo 3 s entre sons', () => {
    const s = criar('todas');
    s.aoAtualizar(ANTES, { ultimaEntradaEm: ENTRADA_NOVA.ultimaEntradaEm, ultimoPedidoEm: PEDIDO_NOVO.ultimoPedidoEm });
    expect(sons()).toBe(1);
    jasmine.clock().tick(2000);
    s.aoAtualizar(ANTES, PEDIDO_NOVO);
    expect(sons()).toBe(1);
    jasmine.clock().tick(1500);
    s.aoAtualizar(ANTES, PEDIDO_NOVO);
    expect(sons()).toBe(2);
  });

  it('com AudioContext suspenso não toca, marca o aviso (só com o som ligado)', () => {
    const s = criar('pedido', 'suspended');
    s.aoAtualizar(ANTES, PEDIDO_NOVO);
    expect(sons()).toBe(0);
    expect(s.bloqueado()).toBeTrue();
    expect(s.precisaToque()).toBeTrue();
  });

  it('com o som desligado o bloqueio não gera aviso', () => {
    const s = criar('pedido', 'suspended');
    expect(s.precisaToque()).toBeTrue();
    s.definirModo('desligado');
    expect(s.bloqueado()).toBeTrue();
    expect(s.precisaToque()).toBeFalse();
  });

  it('liberar chama resume() e tira o aviso', async () => {
    const s = criar('pedido', 'suspended');
    expect(s.precisaToque()).toBeTrue();
    s.liberar();
    expect(ctx.resume).toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(s.precisaToque()).toBeFalse();
  });

  it('testar toca mesmo com o som desligado', () => {
    const s = criar('desligado');
    s.testar();
    expect(sons()).toBe(1);
  });

  it('testar com contexto suspenso libera primeiro e depois toca', async () => {
    const s = criar('desligado', 'suspended');
    s.testar();
    expect(ctx.resume).toHaveBeenCalled();
    expect(sons()).toBe(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(sons()).toBe(1);
  });
});

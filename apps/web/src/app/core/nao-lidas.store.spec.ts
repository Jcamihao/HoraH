import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { NaoLidasDto } from '@hora-h/shared';
import { Api } from './api';
import { AlertaSomService, FABRICA_AUDIO } from './alerta-som.service';
import { AuthStore } from './auth.store';
import { EstabelecimentoStore } from './estabelecimento.store';
import { NaoLidasStore } from './nao-lidas.store';

function resposta(p: Partial<NaoLidasDto> = {}): NaoLidasDto {
  return { total: 0, atendentePendente: 0, ultimaEntradaEm: null, ultimoPedidoEm: null, ...p };
}

/** Deixa as promessas pendentes andarem (o relógio falso não avança o Promise). */
async function assentar(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

describe('NaoLidasStore', () => {
  let api: jasmine.SpyObj<Api>;
  let logado: ReturnType<typeof signal<boolean>>;
  let dono: ReturnType<typeof signal<boolean>>;
  let concluido: ReturnType<typeof signal<boolean>>;
  let usuario: ReturnType<typeof signal<{ estabelecimentoId: string }>>;
  let osciladores: jasmine.Spy;
  let store: NaoLidasStore;

  function montar(): void {
    TestBed.inject(NaoLidasStore);
    TestBed.flushEffects();
  }

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date('2026-11-16T12:00:00.000Z'));
    localStorage.clear();
    localStorage.setItem('hh_aviso_sonoro', 'todas');

    api = jasmine.createSpyObj<Api>('Api', ['get', 'post']);
    api.post.and.resolveTo(null);
    logado = signal(true);
    dono = signal(true);
    concluido = signal(true);
    usuario = signal({ estabelecimentoId: 'salao-a' });

    osciladores = jasmine.createSpy('createOscillator').and.returnValue({
      type: '',
      frequency: { setValueAtTime: () => undefined },
      connect: () => undefined,
      start: () => undefined,
      stop: () => undefined,
    });
    const ctx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createOscillator: osciladores,
      createGain: () => ({ gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }, connect: () => undefined }),
      resume: () => Promise.resolve(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Api, useValue: api },
        { provide: AuthStore, useValue: { logado, ehDono: dono, usuario } },
        { provide: EstabelecimentoStore, useValue: { cadastroConcluido: concluido } },
        { provide: FABRICA_AUDIO, useValue: () => ctx },
      ],
    });
    store = TestBed.inject(NaoLidasStore);
  });

  afterEach(() => {
    TestBed.flushEffects();
    jasmine.clock().uninstall();
    localStorage.clear();
  });

  function sons(): number {
    return osciladores.calls.count() / 2;
  }

  it('só consulta para DONO com cadastro concluído', async () => {
    dono.set(false);
    montar();
    await assentar();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('não consulta enquanto o cadastro não foi concluído', async () => {
    concluido.set(false);
    montar();
    await assentar();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('a primeira resposta preenche os valores e nunca toca som', async () => {
    api.get.and.resolveTo(resposta({ total: 4, atendentePendente: 1, ultimaEntradaEm: '2026-11-16T10:00:00.000Z', ultimoPedidoEm: '2026-11-16T10:00:00.000Z' }));
    montar();
    await assentar();
    expect(store.total()).toBe(4);
    expect(store.atendentePendente()).toBe(1);
    expect(sons()).toBe(0);
  });

  it('cursor que sobe toca o som (modo "todas")', async () => {
    api.get.and.resolveTo(resposta({ total: 1, ultimaEntradaEm: '2026-11-16T10:00:00.000Z' }));
    montar();
    await assentar();
    api.get.and.resolveTo(resposta({ total: 2, ultimaEntradaEm: '2026-11-16T10:01:00.000Z' }));
    jasmine.clock().tick(8000);
    await assentar();
    expect(store.total()).toBe(2);
    expect(sons()).toBe(1);
  });

  it('modo desligado não toca mesmo com cursor subindo', async () => {
    localStorage.setItem('hh_aviso_sonoro', 'desligado');
    TestBed.resetTestingModule();
    api = jasmine.createSpyObj<Api>('Api', ['get', 'post']);
    api.get.and.resolveTo(resposta({ ultimoPedidoEm: '2026-11-16T10:00:00.000Z' }));
    const ctx = { state: 'running', currentTime: 0, destination: {}, createOscillator: osciladores, createGain: () => ({ gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }, connect: () => undefined }), resume: () => Promise.resolve() };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Api, useValue: api },
        { provide: AuthStore, useValue: { logado, ehDono: dono, usuario } },
        { provide: EstabelecimentoStore, useValue: { cadastroConcluido: concluido } },
        { provide: FABRICA_AUDIO, useValue: () => ctx },
      ],
    });
    montar();
    await assentar();
    api.get.and.resolveTo(resposta({ ultimoPedidoEm: '2026-11-16T10:09:00.000Z' }));
    jasmine.clock().tick(8000);
    await assentar();
    expect(sons()).toBe(0);
  });

  it('dois ciclos seguidos com cursor subindo tocam cada um (o intervalo de 3 s fica no serviço)', async () => {
    api.get.and.resolveTo(resposta({ ultimaEntradaEm: '2026-11-16T10:00:00.000Z' }));
    montar();
    await assentar();
    api.get.and.resolveTo(resposta({ ultimaEntradaEm: '2026-11-16T10:01:00.000Z' }));
    jasmine.clock().tick(8000);
    await assentar();
    expect(sons()).toBe(1);
    api.get.and.resolveTo(resposta({ ultimaEntradaEm: '2026-11-16T10:02:00.000Z' }));
    jasmine.clock().tick(8000);
    await assentar();
    expect(sons()).toBe(2);
  });

  it('para ao deslogar: zera os valores e não consulta mais', async () => {
    api.get.and.resolveTo(resposta({ total: 3 }));
    montar();
    await assentar();
    logado.set(false);
    TestBed.flushEffects();
    expect(store.total()).toBe(0);
    const chamadas = api.get.calls.count();
    jasmine.clock().tick(24000);
    await assentar();
    expect(api.get.calls.count()).toBe(chamadas);
  });

  it('falha de rede mantém o último valor', async () => {
    api.get.and.resolveTo(resposta({ total: 5 }));
    montar();
    await assentar();
    api.get.and.rejectWith(new Error('sem rede'));
    jasmine.clock().tick(8000);
    await assentar();
    expect(store.total()).toBe(5);
  });

  it('marcarComoLida desconta já da pílula e manda o POST; falha do POST é tolerada', async () => {
    api.get.and.resolveTo(resposta({ total: 5 }));
    montar();
    await assentar();
    api.post.and.rejectWith(new Error('falhou'));
    store.marcarComoLida('5511999998888', 2);
    expect(store.total()).toBe(3);
    expect(api.post).toHaveBeenCalledWith('/conversas/5511999998888/lida');
    await assentar();
    expect(store.total()).toBe(3);
  });
  it('marcarComoLida nunca deixa o total negativo', async () => {
    api.get.and.resolveTo(resposta({ total: 2 }));
    montar();
    await assentar();
    store.marcarComoLida('5511999998888', 7);
    expect(store.total()).toBe(0);
  });

  it('PROFISSIONAL não consulta nem marca como lida', async () => {
    dono.set(false);
    montar();
    await assentar();
    store.marcarComoLida('5511999998888', 1);
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('cursor que regride numa resposta atrasada não faz o som tocar na seguinte', async () => {
    api.get.and.resolveTo(resposta({ ultimaEntradaEm: '2026-11-16T10:05:00.000Z' }));
    montar();
    await assentar();
    api.get.and.resolveTo(resposta({ ultimaEntradaEm: '2026-11-16T10:00:00.000Z' }));
    jasmine.clock().tick(8000);
    await assentar();
    api.get.and.resolveTo(resposta({ ultimaEntradaEm: '2026-11-16T10:03:00.000Z' }));
    jasmine.clock().tick(8000);
    await assentar();
    expect(sons()).toBe(0);
  });

  it('resposta lenta de um salão anterior é descartada quando a conta troca no meio da requisição', async () => {
    let soltar!: (r: NaoLidasDto) => void;
    api.get.and.returnValue(new Promise<NaoLidasDto>((ok) => (soltar = ok)) as never);
    montar();
    usuario.set({ estabelecimentoId: 'salao-b' });
    api.get.and.resolveTo(resposta({ total: 1 }));
    TestBed.flushEffects();
    await assentar();
    expect(store.total()).toBe(1);
    soltar(resposta({ total: 99, ultimaEntradaEm: '2026-11-16T11:00:00.000Z' }));
    await assentar();
    expect(store.total()).toBe(1);
    expect(sons()).toBe(0);
  });

  it('religar depois de deslogar não acumula timers (uma consulta por ciclo)', async () => {
    api.get.and.resolveTo(resposta());
    montar();
    await assentar();
    logado.set(false);
    TestBed.flushEffects();
    logado.set(true);
    TestBed.flushEffects();
    await assentar();
    api.get.calls.reset();
    jasmine.clock().tick(8000);
    await assentar();
    expect(api.get.calls.count()).toBe(1);
  });
});

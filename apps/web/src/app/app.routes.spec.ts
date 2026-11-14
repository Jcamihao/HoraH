import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Papel, type EstabelecimentoDto } from '@hora-h/shared';
import { routes } from './app.routes';
import { AuthStore } from './core/auth.store';
import { EstabelecimentoStore } from './core/estabelecimento.store';

/** Roteamento de ponta a ponta (rotas e guards reais, auth e salão falsos): onde cada endereço do painel termina. */
describe('rotas do painel por slug', () => {
  let router: Router;
  let papel: Papel | null;
  let salao: Partial<EstabelecimentoDto> | 'fora';

  beforeEach(() => {
    papel = Papel.DONO;
    salao = { id: 'e1', slug: 'salao-da-ana', onboardingConcluido: true };
    const dados = signal<EstabelecimentoDto | null>(null);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        {
          provide: AuthStore,
          useValue: {
            logado: () => papel !== null,
            usuario: () => (papel ? { papel } : null),
            ehDono: () => papel === Papel.DONO,
          },
        },
        {
          provide: EstabelecimentoStore,
          useValue: {
            dados,
            cadastroConcluido: () => true,
            carregar: async () => {
              if (salao === 'fora') throw new Error('api fora');
              dados.set(salao as EstabelecimentoDto);
              return salao as EstabelecimentoDto;
            },
          },
        },
      ],
    });
    router = TestBed.inject(Router);
  });

  const ir = async (url: string) => {
    await router.navigateByUrl(url);
    return router.url;
  };

  it('sem login, o link antigo vai para a entrada guardando o destino', async () => {
    papel = null;
    expect(await ir('/painel/agenda?dia=2026-11-14')).toBe('/entrar?voltar=%2Fpainel%2Fagenda%3Fdia%3D2026-11-14');
  });

  it('sem login, o endereço novo também vai para a entrada', async () => {
    papel = null;
    expect(await ir('/salao-da-ana/painel/agenda')).toBe('/entrar?voltar=%2Fsalao-da-ana%2Fpainel%2Fagenda');
  });

  it('link antigo /painel vira /<slug>/painel', async () => {
    expect(await ir('/painel')).toBe('/salao-da-ana/painel');
  });

  it('link antigo com caminho e query preserva os dois', async () => {
    expect(await ir('/painel/agenda?dia=2026-11-14')).toBe('/salao-da-ana/painel/agenda?dia=2026-11-14');
  });

  it('slug de outro salão no endereço é trocado pelo real, sem loop', async () => {
    expect(await ir('/outro-salao/painel/agenda?dia=2026-11-14')).toBe('/salao-da-ana/painel/agenda?dia=2026-11-14');
  });

  it('slug certo fica como está', async () => {
    expect(await ir('/salao-da-ana/painel/profissionais')).toBe('/salao-da-ana/painel/profissionais');
  });

  it('caminho desconhecido dentro do painel cai no início do painel, sem loop', async () => {
    expect(await ir('/salao-da-ana/painel/nao-existe')).toBe('/salao-da-ana/painel');
  });

  it('profissional na raiz do painel vai para a agenda, e não entra em área de dono', async () => {
    papel = Papel.PROFISSIONAL;
    expect(await ir('/salao-da-ana/painel')).toBe('/salao-da-ana/painel/agenda');
    expect(await ir('/salao-da-ana/painel/servicos')).toBe('/salao-da-ana/painel/agenda');
  });

  it('dono com cadastro pendente vai para o passo a passo, sem loop', async () => {
    salao = { id: 'e1', slug: 'salao-da-ana', onboardingConcluido: false };
    expect(await ir('/painel/agenda')).toBe('/salao-da-ana/painel/cadastro');
  });

  it('com o salão fora do ar, o link antigo fica em /painel (tela de aviso) e não vai para a entrada', async () => {
    salao = 'fora';
    expect(await ir('/painel/agenda')).toBe('/painel/agenda');
  });

  it('logado, /entrar volta para o painel sem loop', async () => {
    expect(await ir('/entrar')).toBe('/salao-da-ana/painel');
  });
});

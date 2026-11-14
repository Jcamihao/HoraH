import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, provideRouter } from '@angular/router';
import type { EstabelecimentoDto } from '@hora-h/shared';
import { EstabelecimentoStore } from './estabelecimento.store';
import { painelLegado, slugDoSalao } from './guards';

const rota = (slug?: string) => ({ params: slug ? { slug } : {} }) as unknown as ActivatedRouteSnapshot;
const estado = (url: string) => ({ url }) as RouterStateSnapshot;

describe('guards do painel por slug', () => {
  let salaoCarrega: () => Promise<EstabelecimentoDto>;
  let router: Router;

  beforeEach(() => {
    salaoCarrega = async () => ({ slug: 'salao-da-ana' }) as unknown as EstabelecimentoDto;
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: EstabelecimentoStore, useValue: { carregar: () => salaoCarrega() } },
      ],
    });
    router = TestBed.inject(Router);
  });

  const rodar = (guard: typeof slugDoSalao, r: ActivatedRouteSnapshot, e: RouterStateSnapshot) =>
    TestBed.runInInjectionContext(() => guard(r, e));

  describe('slugDoSalao', () => {
    it('deixa passar com o slug certo', async () => {
      expect(await rodar(slugDoSalao, rota('salao-da-ana'), estado('/salao-da-ana/painel/agenda'))).toBe(true);
    });

    it('redireciona slug errado preservando resto e query', async () => {
      const r = await rodar(slugDoSalao, rota('outro'), estado('/outro/painel/agenda/5?dia=2026-11-14'));
      expect(router.serializeUrl(r as import('@angular/router').UrlTree)).toBe('/salao-da-ana/painel/agenda/5?dia=2026-11-14');
    });

    it('preserva fragmento', async () => {
      const r = await rodar(slugDoSalao, rota('outro'), estado('/outro/painel/configuracoes#whats'));
      expect(router.serializeUrl(r as import('@angular/router').UrlTree)).toBe('/salao-da-ana/painel/configuracoes#whats');
    });

    it('slug com maiúscula ou espaço no endereço é corrigido para o real', async () => {
      const serializar = (r: unknown) => router.serializeUrl(r as import('@angular/router').UrlTree);
      expect(serializar(await rodar(slugDoSalao, rota('Salao-Da-Ana'), estado('/Salao-Da-Ana/painel/agenda')))).toBe('/salao-da-ana/painel/agenda');
      expect(serializar(await rodar(slugDoSalao, rota(' salao-da-ana'), estado('/%20salao-da-ana/painel/agenda')))).toBe('/salao-da-ana/painel/agenda');
    });

    it('deixa passar se o salão não carregar', async () => {
      salaoCarrega = () => Promise.reject(new Error('api fora'));
      expect(await rodar(slugDoSalao, rota('outro'), estado('/outro/painel'))).toBe(true);
    });
  });

  describe('painelLegado', () => {
    it('redireciona /painel para o slug do salão', async () => {
      const r = await rodar(painelLegado, rota(), estado('/painel'));
      expect(router.serializeUrl(r as import('@angular/router').UrlTree)).toBe('/salao-da-ana/painel');
    });

    it('redireciona /painel/agenda com query preservada', async () => {
      const r = await rodar(painelLegado, rota(), estado('/painel/agenda?dia=2026-11-14'));
      expect(router.serializeUrl(r as import('@angular/router').UrlTree)).toBe('/salao-da-ana/painel/agenda?dia=2026-11-14');
    });

    it('deixa passar se o salão não carregar', async () => {
      salaoCarrega = () => Promise.reject(new Error('api fora'));
      expect(await rodar(painelLegado, rota(), estado('/painel/agenda'))).toBe(true);
    });
  });
});

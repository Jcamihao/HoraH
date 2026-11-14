import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { EstabelecimentoDto, SessaoResposta } from '@hora-h/shared';
import { AuthStore } from './auth.store';
import { EstabelecimentoStore } from './estabelecimento.store';

describe('AuthStore.renovar', () => {
  let auth: AuthStore;
  let ctl: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hh_sessao', '1');
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthStore);
    ctl = TestBed.inject(HttpTestingController);
  });

  afterEach(() => ctl.verify());

  it('sem rede mantém o marcador de sessão, para retomar quando a internet voltar', async () => {
    const r = auth.renovar();
    ctl.expectOne('/api/auth/refresh').error(new ProgressEvent('error'), { status: 0 });
    expect(await r).toBeFalse();
    expect(localStorage.getItem('hh_sessao')).toBe('1');
    expect(auth.logado()).toBeFalse();
  });

  it('504 do service worker offline também mantém o marcador', async () => {
    const r = auth.renovar();
    ctl.expectOne('/api/auth/refresh').flush({}, { status: 504, statusText: 'Gateway Timeout' });
    expect(await r).toBeFalse();
    expect(localStorage.getItem('hh_sessao')).toBe('1');
  });

  it('sessão vencida (401) esquece o marcador', async () => {
    const r = auth.renovar();
    ctl.expectOne('/api/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(await r).toBeFalse();
    expect(localStorage.getItem('hh_sessao')).toBeNull();
  });

  describe('salão em cache', () => {
    const sessao = (estabelecimentoId: string) =>
      ({ accessToken: 'x', expiraEmSeg: 3600, usuario: { id: 'u', estabelecimentoId } }) as unknown as SessaoResposta;
    const guardar = (id: string) => TestBed.inject(EstabelecimentoStore).definir({ id, slug: 'salao-' + id } as unknown as EstabelecimentoDto);

    it('descarta o salão de quem saiu quando outro salão entra na mesma aba', async () => {
      guardar('antigo');
      const r = auth.renovar();
      ctl.expectOne('/api/auth/refresh').flush(sessao('novo'));
      await r;
      expect(TestBed.inject(EstabelecimentoStore).dados()).toBeNull();
    });

    it('mantém o salão quando a sessão é renovada para o mesmo salão', async () => {
      guardar('mesmo');
      const r = auth.renovar();
      ctl.expectOne('/api/auth/refresh').flush(sessao('mesmo'));
      await r;
      expect(TestBed.inject(EstabelecimentoStore).dados()?.id).toBe('mesmo');
    });

    it('descarta o salão ao perder a sessão', async () => {
      guardar('x');
      const r = auth.renovar();
      ctl.expectOne('/api/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
      await r;
      expect(TestBed.inject(EstabelecimentoStore).dados()).toBeNull();
    });
  });
});

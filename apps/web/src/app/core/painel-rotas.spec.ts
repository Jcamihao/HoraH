import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { EstabelecimentoDto } from '@hora-h/shared';
import { EstabelecimentoStore } from './estabelecimento.store';
import { PainelRotas } from './painel-rotas';

/** Só o slug importa para o helper: o resto do salão é preenchido com lixo tipado. */
const salao = (slug: string) => ({ slug }) as unknown as EstabelecimentoDto;

describe('PainelRotas', () => {
  let dados: ReturnType<typeof signal<EstabelecimentoDto | null>>;

  beforeEach(() => {
    dados = signal<EstabelecimentoDto | null>(null);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: EstabelecimentoStore, useValue: { dados } }],
    });
  });

  function configurar(slug: string | null): PainelRotas {
    dados.set(slug ? salao(slug) : null);
    return TestBed.inject(PainelRotas);
  }

  it('monta link com o slug real do salão', () => {
    const rotas = configurar('salao-da-ana');
    expect(rotas.link('agenda', 5)).toEqual(['/', 'salao-da-ana', 'painel', 'agenda', 5]);
    expect(rotas.link()).toEqual(['/', 'salao-da-ana', 'painel']);
  });

  it('sem slug conhecido cai no caminho legado', () => {
    const rotas = configurar(null);
    expect(rotas.slug()).toBeNull();
    expect(rotas.link('agenda', 5)).toEqual(['/painel', 'agenda', 5]);
    expect(rotas.url('agenda')).toBe('/painel/agenda');
  });

  it('url() é o mesmo endereço em string', () => {
    const rotas = configurar('salao-da-ana');
    expect(rotas.url('agenda', 5)).toBe('/salao-da-ana/painel/agenda/5');
    expect(rotas.url()).toBe('/salao-da-ana/painel');
  });

  it('reage à troca de slug no store', () => {
    const rotas = configurar('salao-da-ana');
    dados.set(salao('novo-nome'));
    expect(rotas.url('agenda')).toBe('/novo-nome/painel/agenda');
  });
});

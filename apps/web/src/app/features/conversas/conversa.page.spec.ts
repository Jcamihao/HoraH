import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { BotConversaDto, MensagemChatDto } from '@hora-h/shared';
import { Api } from '../../core/api';
import { NaoLidasStore } from '../../core/nao-lidas.store';
import { ConversaPage } from './conversa.page';

const TELEFONE = '5511999998888';
const AGORA = Date.now();
const AGORA_ISO = new Date(AGORA).toISOString();
const HA_25_HORAS = new Date(AGORA - 25 * 3600_000).toISOString();

function pendente<T>(): { promessa: Promise<T>; resolver: (valor: T) => void } {
  let resolver!: (valor: T) => void;
  const promessa = new Promise<T>((resolve) => { resolver = resolve; });
  return { promessa, resolver };
}

const MENSAGENS: MensagemChatDto[] = [
  { id: 'm1', direcao: 'RECEBIDA', tipo: 'BOT', texto: 'Oi, quero marcar', status: 'LIDA', em: HA_25_HORAS, erro: null },
  { id: 'm2', direcao: 'ENVIADA', tipo: 'MANUAL', texto: 'Claro, qual dia?', status: 'ENTREGUE', em: AGORA_ISO, erro: null },
  { id: 'm3', direcao: 'ENVIADA', tipo: 'LEMBRETE', texto: 'Lembrete: amanhã às 15h', status: 'LIDA', em: AGORA_ISO, erro: null },
];

describe('ConversaPage', () => {
  let fixture: ComponentFixture<ConversaPage>;
  let api: jasmine.SpyObj<Api>;
  let naoLidas: jasmine.SpyObj<NaoLidasStore>;

  function elemento(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function texto(): string {
    return elemento().textContent ?? '';
  }

  function campo(): HTMLTextAreaElement {
    return elemento().querySelector('textarea') as HTMLTextAreaElement;
  }

  function botaoEnviar(): HTMLButtonElement {
    return elemento().querySelector('button[aria-label="Enviar mensagem"]') as HTMLButtonElement;
  }

  async function esperar(): Promise<void> {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function digitar(valor: string): void {
    campo().value = valor;
    campo().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  async function montar(): Promise<void> {
    configurar();
    await esperar();
  }

  function configurar(fusoHorario = 'America/Sao_Paulo'): void {
    api = jasmine.createSpyObj<Api>('Api', ['get', 'post']);
    api.get.and.callFake(((caminho: string) => {
      if (caminho === '/estabelecimento') return Promise.resolve({ fusoHorario });
      if (caminho.endsWith('/bot')) return Promise.resolve({ humanoAtivo: false, ateEm: null });
      return Promise.resolve(MENSAGENS);
    }) as never);
    api.post.and.resolveTo({ id: 'm4', direcao: 'ENVIADA', tipo: 'MANUAL', texto: 'Oi', status: 'NA_FILA', em: new Date().toISOString(), erro: null });
    naoLidas = jasmine.createSpyObj<NaoLidasStore>('NaoLidasStore', ['marcarComoLida']);

    TestBed.configureTestingModule({
      imports: [ConversaPage],
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: Api, useValue: api }, { provide: NaoLidasStore, useValue: naoLidas }],
    });
    // O nome do cliente chega pelo estado da navegação (quem abriu a conversa já o conhece).
    Object.defineProperty(TestBed.inject(Router), 'currentNavigation', { value: () => ({ extras: { state: { nome: 'Ana Souza' } } }) });
    fixture = TestBed.createComponent(ConversaPage);
    fixture.componentRef.setInput('telefone', TELEFONE);
    fixture.detectChanges();
  }

  describe('balões, envio e erros', () => {
    beforeEach(async () => {
      await montar();
    });

    it('põe balões recebidos à esquerda e enviados à direita, com selo só nas automáticas', () => {
      const baloes = Array.from(elemento().querySelectorAll('.bolha')) as HTMLElement[];
      expect(baloes.length).toBe(3);
      expect(baloes[0].classList).toContain('bolha--entrada');
      expect(baloes[1].classList).toContain('bolha--saida');
      expect(baloes[2].classList).toContain('bolha--saida');

      expect(baloes[1].querySelector('.selo')).toBeNull();
      expect(baloes[2].querySelector('.selo')?.textContent).toContain('Lembrete automático');
      expect(texto()).toContain('Bot ligado para este cliente');
      expect(elemento().querySelector('.aviso button')).toBeNull();
    });

    it('mostra um separador por dia (25 h atrás e agora) e o nome do cliente no cabeçalho', () => {
      expect(elemento().querySelectorAll('.dia').length).toBe(2);
      expect(texto()).toContain('Ana Souza');
    });

    it('não busca a lista de conversas só para saber o nome e foca o campo ao abrir', () => {
      expect(api.get.calls.allArgs().some(([caminho]) => caminho === '/conversas')).toBeFalse();
      expect(document.activeElement).toBe(campo());
    });

    it('envia o texto por POST, sem espaços nas pontas, e limpa o campo', async () => {
      api.get.and.callFake(((caminho: string) => Promise.resolve(caminho.endsWith('/bot')
        ? { humanoAtivo: true, ateEm: '2026-11-14T18:30:00.000Z' }
        : MENSAGENS)) as never);
      digitar('  Oi  ');
      botaoEnviar().click();
      await esperar();

      expect(api.post).toHaveBeenCalledOnceWith(`/conversas/${TELEFONE}/mensagens`, { texto: 'Oi' });
      expect(campo().value).toBe('');
      expect(texto()).toContain('Oi');
      expect(texto()).toContain('Bot em pausa para este cliente até 15:30');
    });

    it('mostra a mensagem do 409 num banner e mantém o texto digitado', async () => {
      api.post.and.rejectWith(
        new HttpErrorResponse({ status: 409, error: { message: 'O WhatsApp do salão não está conectado.', statusCode: 409 } }),
      );
      digitar('Tudo bem?');
      botaoEnviar().click();
      await esperar();

      const banner = elemento().querySelector('.banner--bad');
      expect(banner?.textContent).toContain('O WhatsApp do salão não está conectado.');
      expect(campo().value).toBe('Tudo bem?');
    });

    it('o aviso do 409 continua na tela depois da próxima atualização automática', async () => {
      api.post.and.rejectWith(new HttpErrorResponse({ status: 409, error: { message: 'O WhatsApp do salão não está conectado.' } }));
      digitar('Tudo bem?');
      botaoEnviar().click();
      await esperar();
      await ((fixture.componentInstance as unknown as { atualizar: () => Promise<void> }).atualizar());
      fixture.detectChanges();

      expect(elemento().querySelector('.banner--bad')?.textContent).toContain('não está conectado');
    });

    it('não envia texto vazio nem só espaços', async () => {
      digitar('   ');
      expect(botaoEnviar().disabled).toBeTrue();

      campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await esperar();

      expect(api.post).not.toHaveBeenCalled();
    });

    it('Enter envia e Shift+Enter não envia', async () => {
      digitar('Olá');
      campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
      await esperar();
      expect(api.post).not.toHaveBeenCalled();

      campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await esperar();
      expect(api.post).toHaveBeenCalledOnceWith(`/conversas/${TELEFONE}/mensagens`, { texto: 'Olá' });
    });
  });

  describe('reativar o bot', () => {
    beforeEach(async () => {
      configurar();
      api.get.and.callFake(((caminho: string) => {
        if (caminho === '/estabelecimento') return Promise.resolve({ fusoHorario: 'America/Sao_Paulo' });
        if (caminho.endsWith('/bot')) return Promise.resolve({ humanoAtivo: true, ateEm: '2026-11-14T18:30:00.000Z' });
        return Promise.resolve(MENSAGENS);
      }) as never);
      await esperar();
    });

    it('mostra a pausa e reativa pela rota, trocando a faixa', async () => {
      expect(api.get).toHaveBeenCalledWith(`/conversas/${TELEFONE}/bot`);
      expect(texto()).toContain('Bot em pausa para este cliente até 15:30');
      api.post.and.resolveTo({ humanoAtivo: false, ateEm: null });
      (elemento().querySelector('.aviso button') as HTMLButtonElement).click();
      await esperar();
      expect(api.post).toHaveBeenCalledWith(`/conversas/${TELEFONE}/bot/retomar`);
      expect(texto()).toContain('Bot ligado para este cliente');
      expect(elemento().querySelector('.aviso button')).toBeNull();
    });

    it('informa erro e mantém a ação disponível', async () => {
      api.post.and.rejectWith(new Error('falhou'));
      (elemento().querySelector('.aviso button') as HTMLButtonElement).click();
      await esperar();
      expect(elemento().querySelector('.banner--bad')?.textContent).toContain('Não foi possível reativar o bot');
      expect(elemento().querySelector('.aviso button')).not.toBeNull();
    });

    it('bloqueia ações repetidas e envio manual enquanto reativa, sem apagar o rascunho', async () => {
      const retomada = pendente<BotConversaDto>();
      api.post.and.returnValue(retomada.promessa);
      digitar('Mensagem ainda em edição');
      const botao = elemento().querySelector('.aviso button') as HTMLButtonElement;
      botao.click();
      fixture.detectChanges();

      expect(botao.disabled).toBeTrue();
      expect(botao.textContent).toContain('Reativando…');
      expect(botaoEnviar().disabled).toBeTrue();
      botao.click();
      campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await esperar();
      expect(api.post).toHaveBeenCalledOnceWith(`/conversas/${TELEFONE}/bot/retomar`);

      retomada.resolver({ humanoAtivo: false, ateEm: null });
      await esperar();
      expect(campo().value).toBe('Mensagem ainda em edição');
      expect(botaoEnviar().disabled).toBeFalse();
    });

    it('não retoma enquanto há um envio manual em andamento', async () => {
      const envio = pendente<MensagemChatDto>();
      api.post.and.returnValue(envio.promessa);
      digitar('Vou atender você');
      botaoEnviar().click();
      fixture.detectChanges();
      const botao = elemento().querySelector('.aviso button') as HTMLButtonElement;
      expect(botao.disabled).toBeTrue();
      botao.click();
      await (fixture.componentInstance as unknown as { reativarBot: () => Promise<void> }).reativarBot();
      expect(api.post).toHaveBeenCalledOnceWith(`/conversas/${TELEFONE}/mensagens`, { texto: 'Vou atender você' });
      envio.resolver({ ...MENSAGENS[1], id: 'm4', texto: 'Vou atender você' });
      await esperar();
      expect((elemento().querySelector('.aviso button') as HTMLButtonElement).disabled).toBeFalse();
    });

    it('uma consulta iniciada antes da retomada não devolve a faixa antiga de pausa', async () => {
      const consultaAntiga = pendente<BotConversaDto>();
      api.get.and.callFake(((caminho: string) => caminho.endsWith('/bot')
        ? consultaAntiga.promessa : Promise.resolve(MENSAGENS)) as never);
      await (fixture.componentInstance as unknown as { atualizar: () => Promise<void> }).atualizar();
      api.post.and.resolveTo({ humanoAtivo: false, ateEm: null });
      (elemento().querySelector('.aviso button') as HTMLButtonElement).click();
      await esperar();
      expect(texto()).toContain('Bot ligado para este cliente');

      consultaAntiga.resolver({ humanoAtivo: true, ateEm: '2026-11-14T18:30:00.000Z' });
      await esperar();
      expect(texto()).toContain('Bot ligado para este cliente');
      expect(elemento().querySelector('.aviso button')).toBeNull();
    });
  });

  describe('consulta do estado do bot', () => {
    it('usa o fuso do salão para o fim da pausa', async () => {
      configurar('America/Manaus');
      api.get.and.callFake(((caminho: string) => Promise.resolve(caminho === '/estabelecimento'
        ? { fusoHorario: 'America/Manaus' }
        : caminho.endsWith('/bot') ? { humanoAtivo: true, ateEm: '2026-11-14T18:30:00.000Z' } : MENSAGENS)) as never);
      await esperar();
      expect(texto()).toContain('Bot em pausa para este cliente até 14:30');
    });

    it('mostra erro se o estado não carregar e recupera na próxima consulta', async () => {
      configurar();
      api.get.and.callFake(((caminho: string) => caminho.endsWith('/bot')
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(caminho === '/estabelecimento' ? { fusoHorario: 'America/Sao_Paulo' } : MENSAGENS)) as never);
      await esperar();
      expect(texto()).toContain('Não foi possível consultar o estado do bot.');
      expect(texto()).not.toContain('Bot ligado para este cliente');

      api.get.and.callFake(((caminho: string) => Promise.resolve(caminho.endsWith('/bot')
        ? { humanoAtivo: false, ateEm: null } : MENSAGENS)) as never);
      await (fixture.componentInstance as unknown as { atualizar: () => Promise<void> }).atualizar();
      await esperar();
      expect(texto()).toContain('Bot ligado para este cliente');
      expect(texto()).not.toContain('Não foi possível consultar o estado do bot.');
    });
  });

  describe('atualização automática', () => {
    let visivel: jasmine.Spy;

    beforeEach(() => {
      jasmine.clock().install();
      visivel = spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    });

    afterEach(() => {
      jasmine.clock().uninstall();
    });

    async function esperarMicrotarefas(): Promise<void> {
      for (let i = 0; i < 10; i++) await Promise.resolve();
      fixture.detectChanges();
    }

    function chamadasDoHistorico(): number {
      return api.get.calls.all().filter((c) => c.args[0] === `/conversas/${TELEFONE}`).length;
    }

    it('busca de novo a cada 5 s e para ao sair da tela', async () => {
      configurar();
      await esperarMicrotarefas();
      const inicio = chamadasDoHistorico();

      jasmine.clock().tick(5000);
      await esperarMicrotarefas();
      expect(chamadasDoHistorico()).toBe(inicio + 1);
      expect(api.get.calls.all().filter((c) => c.args[0] === `/conversas/${TELEFONE}/bot`).length).toBe(2);

      fixture.destroy();
      jasmine.clock().tick(20000);
      await esperarMicrotarefas();
      expect(chamadasDoHistorico()).toBe(inicio + 1);
      expect(visivel).toHaveBeenCalled();
    });

    it('se chegaram 50 mensagens ou mais entre duas buscas, mostra as recentes e oferece as anteriores (sem buraco)', async () => {
      configurar();
      await esperarMicrotarefas();
      expect(elemento().querySelectorAll('.bolha').length).toBe(3);

      const novas: MensagemChatDto[] = Array.from({ length: 50 }, (_, i) => ({
        id: `n${i}`, direcao: 'RECEBIDA', tipo: 'BOT', texto: `nova ${i}`, status: 'ENTREGUE', em: new Date(AGORA + 60_000 + i * 1000).toISOString(), erro: null,
      }));
      api.get.and.callFake(((caminho: string) => Promise.resolve(caminho === '/estabelecimento' ? { fusoHorario: 'America/Sao_Paulo' } : caminho.endsWith('/bot') ? { humanoAtivo: false, ateEm: null } : novas)) as never);
      jasmine.clock().tick(5000);
      await esperarMicrotarefas();

      expect(elemento().querySelectorAll('.bolha').length).toBe(50);
      expect(texto()).not.toContain('Oi, quero marcar');
      expect(texto()).toContain('Carregar mensagens anteriores');
    });
  });

  describe('marcar como lida', () => {
    it('marca como lida ao abrir a conversa', async () => {
      await montar();
      expect(naoLidas.marcarComoLida).toHaveBeenCalledWith(TELEFONE, 0);
    });

    it('com a aba visível, marca como lida quando chega mensagem recebida nova', async () => {
      await montar();
      naoLidas.marcarComoLida.calls.reset();
      const nova: MensagemChatDto = { id: 'm9', direcao: 'RECEBIDA', tipo: 'BOT', texto: 'Chegou agora', status: 'LIDA', em: AGORA_ISO, erro: null };
      api.get.and.callFake(((caminho: string) => {
        if (caminho.endsWith('/bot')) return Promise.resolve({ humanoAtivo: false, ateEm: null });
        return Promise.resolve([...MENSAGENS, nova]);
      }) as never);
      document.dispatchEvent(new Event('visibilitychange'));
      await esperar();
      expect(naoLidas.marcarComoLida).toHaveBeenCalledWith(TELEFONE, 1);
    });

    it('mensagem enviada pelo dono não conta como nova para leitura', async () => {
      await montar();
      naoLidas.marcarComoLida.calls.reset();
      const minha: MensagemChatDto = { id: 'm8', direcao: 'ENVIADA', tipo: 'MANUAL', texto: 'Ok', status: 'ENTREGUE', em: AGORA_ISO, erro: null };
      api.get.and.callFake(((caminho: string) => {
        if (caminho.endsWith('/bot')) return Promise.resolve({ humanoAtivo: false, ateEm: null });
        return Promise.resolve([...MENSAGENS, minha]);
      }) as never);
      document.dispatchEvent(new Event('visibilitychange'));
      await esperar();
      expect(naoLidas.marcarComoLida).not.toHaveBeenCalled();
    });
    it('com a aba oculta não marca; ao voltar a aba, marca (o que chegou oculto não fica sem leitura)', async () => {
      const estado = spyOnProperty(document, 'visibilityState').and.returnValue('hidden');
      await montar();
      expect(naoLidas.marcarComoLida).not.toHaveBeenCalled();
      estado.and.returnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await esperar();
      expect(naoLidas.marcarComoLida).toHaveBeenCalledOnceWith(TELEFONE, 0);
    });
  });
});

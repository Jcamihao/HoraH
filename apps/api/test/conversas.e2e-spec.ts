import { normalizarWhatsapp } from '@hora-h/shared';
import { WaAkgFake } from './waakg-fake';
import {
  Ambiente, SalaoPronto, auth, diaFuturo, envWhatsapp, enviarWebhookWa, instante, limparBanco, logarProfissional, montarSalao, subirApp, whatsappUnico,
} from './helpers';

async function esperar(condicao: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const fim = Date.now() + ms;
  while (!(await condicao()) && Date.now() < fim) await new Promise((r) => setTimeout(r, 25));
}

let seqCelular = 0;
/** Celular canônico válido (55 + DDD 11 + 9 + 8 dígitos), diferente a cada chamada. */
function novoCelular(): string {
  seqCelular += 1;
  return `55119${String(80_000_000 + seqCelular).padStart(8, '0')}`;
}

const MIN = 60_000;
const SEM_CONEXAO = 'O WhatsApp do salão não está conectado.';

describe('Conversas: tela de conversas do WhatsApp (dono)', () => {
  let env: Ambiente;
  let fake: WaAkgFake;
  let rotinas: { processarWhatsapp: (agora?: Date) => Promise<unknown> };
  const sql = () => env.prisma.semTenant;
  const idSessao = (s: SalaoPronto) => s.dono.estabelecimentoId;

  beforeAll(async () => {
    fake = await new WaAkgFake().iniciar();
    env = await subirApp(envWhatsapp(fake.url));
    await limparBanco(env.prisma);
    const { RotinasService } = await import('../src/rotinas/rotinas.service');
    rotinas = env.app.get(RotinasService);
  });
  afterAll(async () => {
    await env.fechar();
    await fake.parar();
  });
  beforeEach(() => { fake.envios.length = 0; fake.falhasDeEnvio = 0; });

  async function ligar(s: SalaoPronto): Promise<void> {
    await env.http().post('/api/whatsapp/conectar').set(s.h).expect(200);
    fake.conectar(idSessao(s));
    await enviarWebhookWa(env, 'connection.update', idSessao(s), { status: 'CONNECTED', qr: null }).expect(200);
  }
  /** Cliente escreve no WhatsApp do salão (webhook assinado). */
  async function clienteDiz(s: SalaoPronto, telefone: string, texto: string, id = `IN${Math.random()}`): Promise<void> {
    await enviarWebhookWa(env, 'message.received', idSessao(s), {
      from: `${telefone}@s.whatsapp.net`, isGroup: false, chatType: 'PERSONAL', type: 'TEXT', content: texto,
      key: { id, fromMe: false },
    }).expect(200);
  }
  const envioPara = (telefone: string) => fake.envios.filter((e) => e.jid === `${telefone}@s.whatsapp.net`);

  describe('reativar bot', () => {
    it('reinicia uma conversa no meio do fluxo e aceita retomadas repetidas e simultâneas sem duplicar', async () => {
      const s = await montarSalao(env);
      const tel = novoCelular();
      const respostas = await Promise.all(Array.from({ length: 4 }, () =>
        env.http().post(`/api/conversas/${tel}/bot/retomar`).set(s.h)));
      for (const resposta of respostas) {
        expect(resposta.status).toBe(201);
        expect(resposta.body).toEqual({ humanoAtivo: false, ateEm: null });
      }
      expect(await sql().conversaBot.count({ where: { estabelecimentoId: idSessao(s), telefone: tel } })).toBe(1);
      await sql().conversaBot.updateMany({
        where: { estabelecimentoId: idSessao(s), telefone: tel }, data: { estado: 'NOME', dados: { nome: 'Passo antigo' } },
      });
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(s.h).expect(201);
      expect(await sql().conversaBot.findFirst({ where: { estabelecimentoId: idSessao(s), telefone: tel } }))
        .toMatchObject({ estado: 'MENU', dados: {}, botRetomadoEm: expect.any(Date) });
      expect(envioPara(tel)).toHaveLength(0);
    });

    it('calcula o prazo pela última manual, ignora as anteriores à retomada e vence o empate de milissegundo', async () => {
      const s = await montarSalao(env);
      const tel = novoCelular();
      const retomada = new Date(Date.now() - MIN);
      await sql().conversaBot.create({ data: { estabelecimentoId: idSessao(s), telefone: tel, estado: 'MENU', dados: {}, botRetomadoEm: retomada } });
      const manual = await sql().mensagemLog.create({ data: {
        estabelecimentoId: idSessao(s), telefone: tel, texto: 'Manual', tipo: 'MANUAL', direcao: 'ENVIADA', status: 'ENVIADA', createdAt: retomada,
      } });
      await env.http().get(`/api/conversas/${tel}/bot`).set(s.h).expect(200).expect({ humanoAtivo: false, ateEm: null });
      const posterior = new Date(retomada.getTime() + 1);
      await sql().mensagemLog.update({ where: { id: manual.id }, data: { createdAt: posterior } });
      await env.http().get(`/api/conversas/${tel}/bot`).set(s.h).expect(200)
        .expect({ humanoAtivo: true, ateEm: new Date(posterior.getTime() + 4 * 60 * MIN).toISOString() });
      await sql().mensagemLog.update({ where: { id: manual.id }, data: { createdAt: new Date(Date.now() - 4 * 60 * MIN - MIN) } });
      await env.http().get(`/api/conversas/${tel}/bot`).set(s.h).expect(200).expect({ humanoAtivo: false, ateEm: null });
    });

    it('retoma sem enviar, reinicia o fluxo, atualiza a lista e uma nova mensagem manual volta a pausar', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await sql().conversaBot.create({ data: { estabelecimentoId: idSessao(s), telefone: tel, estado: 'NOME', dados: {} } });
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'Oi' }).expect(201);
      await esperar(() => envioPara(tel).length >= 1); // o despacho da mensagem manual é assíncrono (void despachar)
      await clienteDiz(s, tel, 'olá');
      expect(envioPara(tel)).toHaveLength(1);
      const estado = (await env.http().get(`/api/conversas/${tel}/bot`).set(s.h).expect(200)).body;
      expect(estado).toMatchObject({ humanoAtivo: true, ateEm: expect.any(String) });
      const antes = envioPara(tel).length;
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(s.h).expect(201).expect({ humanoAtivo: false, ateEm: null });
      expect(envioPara(tel)).toHaveLength(antes);
      expect((await env.http().get('/api/conversas').set(s.h).expect(200)).body.find((c: any) => c.telefone === tel).humanoAtivo).toBe(false);
      await clienteDiz(s, tel, 'oi');
      await esperar(() => envioPara(tel).length > antes);
      expect(envioPara(tel).length).toBeGreaterThan(antes);
      await sql().mensagemLog.create({ data: { estabelecimentoId: idSessao(s), telefone: tel, texto: 'Nova manual', tipo: 'MANUAL', direcao: 'ENVIADA', status: 'ENVIADA', createdAt: new Date(Date.now() + 10) } });
      expect((await env.http().get(`/api/conversas/${tel}/bot`).set(s.h).expect(200)).body.humanoAtivo).toBe(true);
      const depois = envioPara(tel).length;
      await clienteDiz(s, tel, 'oi de novo');
      expect(envioPara(tel)).toHaveLength(depois);
    });

    it('isola salões, recusa profissional e valida telefone', async () => {
      const a = await montarSalao(env);
      const b = await montarSalao(env);
      await ligar(a);
      const tel = novoCelular();
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(a.h).send({ texto: 'Oi' }).expect(201);
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(b.h).expect(201);
      expect((await env.http().get(`/api/conversas/${tel}/bot`).set(a.h).expect(200)).body.humanoAtivo).toBe(true);
      const tokenProf = await logarProfissional(env, a.h, a.profId);
      await env.http().get(`/api/conversas/${tel}/bot`).set(auth(tokenProf)).expect(403);
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(auth(tokenProf)).expect(403);
      await env.http().get(`/api/conversas/${tel}/bot`).expect(401);
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).expect(401);
      await env.http().get('/api/conversas/123/bot').set(a.h).expect(400);
      await env.http().post('/api/conversas/123/bot/retomar').set(a.h).expect(400);
    });
  });

  describe('GET /api/conversas (lista)', () => {
    it('vazia quando não há mensagens', async () => {
      const s = await montarSalao(env);
      const r = await env.http().get('/api/conversas').set(s.h).expect(200);
      expect(r.body).toEqual([]);
    });

    it('uma linha por telefone, mais recente primeiro, com nome do cliente e selo de atendimento humano', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const a = novoCelular();
      const b = novoCelular();
      await sql().cliente.create({ data: { estabelecimentoId: idSessao(s), nome: 'Maria', whatsapp: a } });
      await clienteDiz(s, a, 'oi');
      await esperar(() => envioPara(a).length > 0); // resposta do bot para A
      await new Promise((r) => setTimeout(r, 20));
      await env.http().post(`/api/conversas/${b}/mensagens`).set(s.h).send({ texto: 'Tudo bem, Ana?' }).expect(201);

      const r = await env.http().get('/api/conversas').set(s.h).expect(200);
      expect(r.body.map((c: { telefone: string }) => c.telefone)).toEqual([b, a]);
      const [conversaB, conversaA] = r.body;
      expect(conversaB).toEqual({
        telefone: b, nome: null, ultimaMensagem: 'Tudo bem, Ana?', ultimaEm: expect.any(String), ultimaDirecao: 'ENVIADA', humanoAtivo: true, naoLidas: 0, atendentePendente: false,
      });
      expect(conversaA).toMatchObject({ telefone: a, nome: 'Maria', ultimaDirecao: 'ENVIADA', humanoAtivo: false });
    });

    it('corta a prévia em 120 caracteres', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const a = novoCelular();
      await env.http().post(`/api/conversas/${a}/mensagens`).set(s.h).send({ texto: 'x'.repeat(300) }).expect(201);
      const r = await env.http().get('/api/conversas').set(s.h).expect(200);
      expect(r.body[0].ultimaMensagem).toBe('x'.repeat(120));
      expect(r.body[0].ultimaDirecao).toBe('ENVIADA');
    });

    it('isolamento: o salão não vê as conversas de outro salão', async () => {
      const a = await montarSalao(env);
      const b = await montarSalao(env);
      await ligar(a);
      const tel = novoCelular();
      await clienteDiz(a, tel, 'oi de A');
      await esperar(() => envioPara(tel).length > 0);
      const lista = await env.http().get('/api/conversas').set(b.h).expect(200);
      expect(lista.body).toEqual([]);
      const historico = await env.http().get(`/api/conversas/${tel}`).set(b.h).expect(200);
      expect(historico.body).toEqual([]);
    });
  });

  describe('GET /api/conversas/:telefone (histórico)', () => {
    it('pagina para trás com `antes`, em ordem crescente de `em` (enviadaEm ?? createdAt), sem repetir nem pular', async () => {
      const s = await montarSalao(env);
      const tel = novoCelular();
      const base = Date.now() - 6 * 60 * MIN;
      // i1, i3, i5 foram enviadas depois de criadas: a ordem por `em` não bate com a de criação.
      const linhas = [
        { i: 0, c: 0, e: null, direcao: 'RECEBIDA', tipo: 'BOT' },
        { i: 1, c: 60, e: 150, direcao: 'ENVIADA', tipo: 'BOT' },
        { i: 2, c: 120, e: null, direcao: 'RECEBIDA', tipo: 'BOT' },
        { i: 3, c: 180, e: 210, direcao: 'ENVIADA', tipo: 'MANUAL' },
        { i: 4, c: 240, e: null, direcao: 'RECEBIDA', tipo: 'BOT' },
        { i: 5, c: 300, e: 330, direcao: 'ENVIADA', tipo: 'LEMBRETE' },
        { i: 6, c: 360, e: null, direcao: 'RECEBIDA', tipo: 'BOT' },
      ];
      for (const l of linhas) {
        await sql().mensagemLog.create({
          data: {
            estabelecimentoId: idSessao(s), direcao: l.direcao as 'ENVIADA', tipo: l.tipo as 'BOT', status: l.direcao === 'ENVIADA' ? 'ENVIADA' : 'ENTREGUE',
            telefone: tel, texto: `msg ${l.i}`, createdAt: new Date(base + l.c * 1000),
            ...(l.e !== null ? { enviadaEm: new Date(base + l.e * 1000) } : {}),
          },
        });
      }
      const esperado = [0, 2, 1, 3, 4, 5, 6].map((i) => `msg ${i}`);

      const p1 = (await env.http().get(`/api/conversas/${tel}?limite=3`).set(s.h).expect(200)).body;
      expect(p1.map((m: { texto: string }) => m.texto)).toEqual(['msg 4', 'msg 5', 'msg 6']);
      const p2 = (await env.http().get(`/api/conversas/${tel}?limite=3&antes=${encodeURIComponent(p1[0].em)}`).set(s.h).expect(200)).body;
      expect(p2.map((m: { texto: string }) => m.texto)).toEqual(['msg 2', 'msg 1', 'msg 3']);
      const p3 = (await env.http().get(`/api/conversas/${tel}?limite=3&antes=${encodeURIComponent(p2[0].em)}`).set(s.h).expect(200)).body;
      expect(p3.map((m: { texto: string }) => m.texto)).toEqual(['msg 0']);
      expect([...p3, ...p2, ...p1].map((m) => m.texto)).toEqual(esperado);

      const tudo = (await env.http().get(`/api/conversas/${tel}`).set(s.h).expect(200)).body;
      expect(tudo).toHaveLength(7);
      const mensagem = tudo.find((m: { texto: string }) => m.texto === 'msg 3');
      expect(mensagem).toMatchObject({ direcao: 'ENVIADA', tipo: 'MANUAL', status: 'ENVIADA', erro: null });
    });

    it('400 para limite fora de 1..100 e para `antes` inválido', async () => {
      const s = await montarSalao(env);
      const tel = novoCelular();
      await env.http().get(`/api/conversas/${tel}?limite=101`).set(s.h).expect(400);
      await env.http().get(`/api/conversas/${tel}?limite=0`).set(s.h).expect(400);
      await env.http().get(`/api/conversas/${tel}?antes=ontem`).set(s.h).expect(400);
    });

    it('400 "Telefone inválido." para telefone fora do formato', async () => {
      const s = await montarSalao(env);
      const r = await env.http().get('/api/conversas/123').set(s.h).expect(400);
      expect(r.body.message).toBe('Telefone inválido.');
    });

    it('aceita o telefone em outros formatos (normalizado para a forma canônica)', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await clienteDiz(s, tel, 'oi');
      await esperar(() => envioPara(tel).length > 0);
      const formatado = `(${tel.slice(2, 4)}) ${tel.slice(4, 9)}-${tel.slice(9)}`;
      const r = await env.http().get(`/api/conversas/${encodeURIComponent(formatado)}`).set(s.h).expect(200);
      expect(r.body.length).toBeGreaterThan(0);
    });
  });

  describe('POST /api/conversas/:telefone/mensagens (enviar)', () => {
    it('envia pelo WhatsApp do salão e devolve a mensagem criada (tipo MANUAL, texto sem espaços nas pontas)', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      const r = await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: '  Oi, tudo certo?  ' }).expect(201);
      expect(r.body).toMatchObject({ direcao: 'ENVIADA', tipo: 'MANUAL', texto: 'Oi, tudo certo?', erro: null });
      expect(['NA_FILA', 'ENVIADA']).toContain(r.body.status);
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel).map((e) => e.texto)).toEqual(['Oi, tudo certo?']);
      const gravada = await sql().mensagemLog.findUniqueOrThrow({ where: { id: r.body.id } });
      expect(gravada.chave).toMatch(new RegExp(`^manual:${tel}:\\d+:`));
    });

    it('409 "O WhatsApp do salão não está conectado." sem ConexaoWhatsapp', async () => {
      const s = await montarSalao(env);
      const r = await env.http().post(`/api/conversas/${novoCelular()}/mensagens`).set(s.h).send({ texto: 'oi' }).expect(409);
      expect(r.body.message).toBe(SEM_CONEXAO);
    });

    it('409 quando a conexão existe mas não está CONECTADA', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await sql().conexaoWhatsapp.update({ where: { estabelecimentoId: idSessao(s) }, data: { status: 'DESCONECTADA' } });
      const tel = novoCelular();
      const r = await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'oi' }).expect(409);
      expect(r.body.message).toBe(SEM_CONEXAO);
      expect(await sql().mensagemLog.count({ where: { telefone: tel } })).toBe(0);
    });

    it('400 para texto vazio, só espaços ou com mais de 2000 caracteres; 400 para telefone inválido', async () => {
      const s = await montarSalao(env);
      const tel = novoCelular();
      const vazio = await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: '' }).expect(400);
      expect(vazio.body.message).toEqual(expect.arrayContaining(['Escreva uma mensagem para enviar.']));
      const espacos = await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: '   ' }).expect(400);
      expect(espacos.body.message).toEqual(expect.arrayContaining(['Escreva uma mensagem para enviar.']));
      const longo = await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'a'.repeat(2001) }).expect(400);
      expect(longo.body.message).toEqual(expect.arrayContaining(['A mensagem pode ter até 2000 caracteres.']));
      const telInvalido = await env.http().post('/api/conversas/123/mensagens').set(s.h).send({ texto: 'oi' }).expect(400);
      expect(telInvalido.body.message).toBe('Telefone inválido.');
    });

    it('429 "Devagar..." quando chega outra mensagem em menos de 2 s no mesmo salão', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'primeira' }).expect(201);
      const r = await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'duplo toque' }).expect(429);
      expect(r.body.message).toBe('Devagar: espere um instante para enviar de novo.');
      expect(await sql().mensagemLog.count({ where: { telefone: tel, tipo: 'MANUAL' } })).toBe(1);
      await new Promise((r2) => setTimeout(r2, 2100));
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'depois' }).expect(201);
    });
  });

  describe('permissões', () => {
    it('403 para profissional nas três rotas', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tokenProf = await logarProfissional(env, s.h, s.profId);
      const tel = novoCelular();
      await env.http().get('/api/conversas').set(auth(tokenProf)).expect(403);
      await env.http().get(`/api/conversas/${tel}`).set(auth(tokenProf)).expect(403);
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(auth(tokenProf)).send({ texto: 'oi' }).expect(403);
      expect(await sql().mensagemLog.count({ where: { telefone: tel } })).toBe(0);
    });
  });

  describe('trava do bot (atendimento humano ativo)', () => {
    async function ativarAtendimentoHumano(s: SalaoPronto, telefone: string): Promise<void> {
      await env.http().post(`/api/conversas/${telefone}/mensagens`).set(s.h).send({ texto: 'Já te respondo' }).expect(201);
      await esperar(() => envioPara(telefone).length > 0);
      fake.envios.length = 0;
    }

    async function agendamentoComLembretePendente(s: SalaoPronto, telefone: string): Promise<string> {
      const criado = (await env.http().post('/api/agenda/agendamentos').set(s.h).send({
        profissionalId: s.profId,
        servicoId: s.servicoId,
        inicio: instante(s.fuso, diaFuturo(s.fuso, 4, 1), '10:00'),
        nome: 'Cliente do lembrete',
        whatsapp: telefone,
      }).expect(201)).body;
      await esperar(() => envioPara(telefone).length > 0);
      await sql().agendamento.update({ where: { id: criado.id }, data: { lembreteEnviadoEm: new Date() } });
      fake.envios.length = 0;
      return criado.id;
    }

    it('depois de uma mensagem MANUAL o bot não responde; passadas 4 h, responde de novo', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();

      await clienteDiz(s, tel, 'oi', 'BOT-1');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel)).toHaveLength(1); // antes do humano, o bot responde (menu)

      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'Já te respondo' }).expect(201);
      await esperar(() => envioPara(tel).length >= 2);
      fake.envios.length = 0;

      await clienteDiz(s, tel, '1', 'BOT-2');
      await new Promise((r) => setTimeout(r, 200));
      expect(envioPara(tel)).toHaveLength(0); // bot calado
      const historico = (await env.http().get(`/api/conversas/${tel}`).set(s.h).expect(200)).body;
      expect(historico.at(-1)).toMatchObject({ direcao: 'RECEBIDA', texto: '1' }); // mensagem do cliente ficou registrada
      const lista = (await env.http().get('/api/conversas').set(s.h).expect(200)).body;
      expect(lista[0]).toMatchObject({ telefone: tel, humanoAtivo: true });

      // Passaram-se 4 h desde a última mensagem do dono.
      await sql().mensagemLog.updateMany({
        where: { estabelecimentoId: idSessao(s), telefone: tel, tipo: 'MANUAL' },
        data: { createdAt: new Date(Date.now() - 4 * 60 * MIN - MIN) },
      });
      const depois = (await env.http().get('/api/conversas').set(s.h).expect(200)).body;
      expect(depois[0].humanoAtivo).toBe(false);

      await clienteDiz(s, tel, 'menu', 'BOT-3');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel).length).toBeGreaterThan(0); // bot voltou
    });

    it('texto comum durante atendimento humano fica registrado, mas não recebe resposta do bot', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await ativarAtendimentoHumano(s, tel);

      await clienteDiz(s, tel, 'oi, ainda está aí?', 'HUMANO-COMUM');
      await new Promise((r) => setTimeout(r, 200));

      expect(envioPara(tel)).toHaveLength(0);
      expect(await sql().mensagemLog.findFirst({ where: { estabelecimentoId: idSessao(s), telefone: tel, direcao: 'RECEBIDA', texto: 'oi, ainda está aí?' } })).not.toBeNull();
    });

    it('resposta 1 confirma lembrete pendente mesmo durante atendimento humano', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      const agendamentoId = await agendamentoComLembretePendente(s, tel);
      await ativarAtendimentoHumano(s, tel);

      await clienteDiz(s, tel, '1', 'HUMANO-CONFIRMA');
      await esperar(() => envioPara(tel).length > 0);

      expect((await sql().agendamento.findUniqueOrThrow({ where: { id: agendamentoId } })).confirmacao).toBe('CONFIRMADO');
      expect(envioPara(tel).at(-1)?.texto).toContain('Confirmado!');
    });

    it('resposta 2 cancela lembrete pendente mesmo durante atendimento humano', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      const agendamentoId = await agendamentoComLembretePendente(s, tel);
      await ativarAtendimentoHumano(s, tel);

      await clienteDiz(s, tel, '2', 'HUMANO-CANCELA');
      await esperar(() => envioPara(tel).length > 0);

      expect((await sql().agendamento.findUniqueOrThrow({ where: { id: agendamentoId } })).status).toBe('CANCELADO');
      expect(envioPara(tel).at(-1)?.texto).toContain('cancelei');
    });

    it('resposta 1 sem lembrete pendente continua silenciosa durante atendimento humano', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await ativarAtendimentoHumano(s, tel);

      await clienteDiz(s, tel, '1', 'HUMANO-SEM-LEMBRETE');
      await new Promise((r) => setTimeout(r, 200));

      expect(envioPara(tel)).toHaveLength(0);
    });

    it('sinônimo de resposta ao lembrete continua silencioso durante atendimento humano', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      const agendamentoId = await agendamentoComLembretePendente(s, tel);
      await ativarAtendimentoHumano(s, tel);

      await clienteDiz(s, tel, 'sim', 'HUMANO-SINONIMO');
      await new Promise((r) => setTimeout(r, 200));

      expect(envioPara(tel)).toHaveLength(0);
      expect((await sql().agendamento.findUniqueOrThrow({ where: { id: agendamentoId } })).confirmacao).toBe('PENDENTE');
    });
  });

  describe('modo restrito (assinatura bloqueada)', () => {
    it('402 ao enviar, nada é gravado; ler a lista e o histórico continua valendo', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await sql().assinatura.update({ where: { estabelecimentoId: idSessao(s) }, data: { status: 'BLOQUEADA' } });
      const r = await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'oi' }).expect(402);
      expect(r.body.code).toBe('ASSINATURA_RESTRITA');
      expect(await sql().mensagemLog.count({ where: { telefone: tel } })).toBe(0);
      await env.http().get('/api/conversas').set(s.h).expect(200);
      await env.http().get(`/api/conversas/${tel}`).set(s.h).expect(200);
      await env.http().get(`/api/conversas/${tel}/bot`).set(s.h).expect(200);
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(s.h).expect(402);
      expect(await sql().conversaBot.count({ where: { estabelecimentoId: idSessao(s), telefone: tel } })).toBe(0);
    });
  });

  describe('isolamento entre salões (mesmo telefone de cliente nos dois)', () => {
    it('cada salão vê só o seu histórico e a trava do bot de um não cala o bot do outro', async () => {
      const a = await montarSalao(env);
      const b = await montarSalao(env);
      await ligar(a);
      await ligar(b);
      const tel = novoCelular();
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(b.h).send({ texto: 'segredo do salão B' }).expect(201);

      // B está "atendendo" esse telefone; A não tem nada com ele.
      expect((await env.http().get('/api/conversas').set(a.h).expect(200)).body).toEqual([]);
      expect((await env.http().get(`/api/conversas/${tel}`).set(a.h).expect(200)).body).toEqual([]);

      // O cliente escreve para o salão A: o bot de A responde, a mensagem de B não vaza para A.
      await clienteDiz(a, tel, 'oi');
      await esperar(() => envioPara(tel).some((e) => e.sessionId === idSessao(a)));
      expect(envioPara(tel).filter((e) => e.sessionId === idSessao(a))).toHaveLength(1);
      const historicoA = (await env.http().get(`/api/conversas/${tel}`).set(a.h).expect(200)).body;
      expect(historicoA.map((m: { texto: string }) => m.texto)).not.toContain('segredo do salão B');
      expect((await env.http().get('/api/conversas').set(a.h).expect(200)).body[0].humanoAtivo).toBe(false);
      const historicoB = (await env.http().get(`/api/conversas/${tel}`).set(b.h).expect(200)).body;
      expect(historicoB.map((m: { texto: string }) => m.texto)).toEqual(['segredo do salão B']);
    });
  });

  describe('a trava do bot é por cliente e o nome é do próprio salão', () => {
    it('falar com um cliente não cala o bot para os outros clientes do mesmo salão', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const atendido = novoCelular();
      const outro = novoCelular();
      await env.http().post(`/api/conversas/${atendido}/mensagens`).set(s.h).send({ texto: 'Oi' }).expect(201);
      await esperar(() => envioPara(atendido).length > 0);
      fake.envios.length = 0;
      await clienteDiz(s, outro, 'oi');
      await esperar(() => envioPara(outro).length > 0);
      expect(envioPara(outro).length).toBeGreaterThan(0);
    });

    it('o nome vem só dos clientes do salão: cliente de outro salão com o mesmo telefone não aparece', async () => {
      const a = await montarSalao(env);
      const b = await montarSalao(env);
      await ligar(a);
      const tel = novoCelular();
      await sql().cliente.create({ data: { estabelecimentoId: idSessao(b), nome: 'Cliente do Salão B', whatsapp: tel } });
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(a.h).send({ texto: 'oi' }).expect(201);
      const lista = (await env.http().get('/api/conversas').set(a.h).expect(200)).body;
      expect(lista[0]).toMatchObject({ telefone: tel, nome: null });
    });
  });

  describe('lista: limite de 100 conversas', () => {
    it('devolve só as 100 mais recentes, mais recente primeiro', async () => {
      const s = await montarSalao(env);
      const base = Date.now() - 10 * 60 * MIN;
      const fones = Array.from({ length: 105 }, () => novoCelular());
      await sql().mensagemLog.createMany({
        data: fones.map((telefone, i) => ({
          estabelecimentoId: idSessao(s), direcao: 'RECEBIDA' as const, tipo: 'BOT' as const, status: 'ENTREGUE' as const,
          telefone, texto: `m${i}`, createdAt: new Date(base + i * MIN),
        })),
      });
      // segunda mensagem antiga do telefone mais velho não pode "ressuscitar" a conversa nem duplicar
      await sql().mensagemLog.create({
        data: { estabelecimentoId: idSessao(s), direcao: 'RECEBIDA', tipo: 'BOT', status: 'ENTREGUE', telefone: fones[0], texto: 'velha', createdAt: new Date(base - MIN) },
      });
      const r = (await env.http().get('/api/conversas').set(s.h).expect(200)).body;
      expect(r).toHaveLength(100);
      expect(r[0].telefone).toBe(fones[104]);
      expect(r[99].telefone).toBe(fones[5]);
      expect(new Set(r.map((c: { telefone: string }) => c.telefone)).size).toBe(100);
    });
  });

  describe('janela do atendimento humano', () => {
    it('3 h 55 min depois da mensagem do dono ainda vale (bot calado, selo ligado); 4 h 05 min não', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'um instante' }).expect(201);
      await esperar(() => envioPara(tel).length > 0);
      fake.envios.length = 0;
      const recuar = (min: number) => sql().mensagemLog.updateMany({
        where: { estabelecimentoId: idSessao(s), telefone: tel, tipo: 'MANUAL' }, data: { createdAt: new Date(Date.now() - min * MIN) },
      });

      await recuar(3 * 60 + 55);
      expect((await env.http().get('/api/conversas').set(s.h).expect(200)).body[0].humanoAtivo).toBe(true);
      await clienteDiz(s, tel, 'oi');
      await new Promise((r) => setTimeout(r, 200));
      expect(envioPara(tel)).toHaveLength(0);

      await recuar(4 * 60 + 5);
      expect((await env.http().get('/api/conversas').set(s.h).expect(200)).body[0].humanoAtivo).toBe(false);
      await clienteDiz(s, tel, 'menu');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel).length).toBeGreaterThan(0);
    });

    it('com o humano ativo, confirmação e lembrete automáticos continuam saindo', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const whatsapp = whatsappUnico();
      const tel = normalizarWhatsapp(whatsapp)!;
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'Oi, sou eu' }).expect(201);
      await esperar(() => envioPara(tel).length > 0);
      fake.envios.length = 0;

      const ag = (await env.http().post('/api/agenda/agendamentos').set(s.h).send({
        profissionalId: s.profId, servicoId: s.servicoId, inicio: instante(s.fuso, diaFuturo(s.fuso, 4, 1), '10:00'), nome: 'Cliente Humano', whatsapp,
      }).expect(201)).body;
      await esperar(() => envioPara(tel).some((e) => /confirmado/.test(e.texto)));
      expect(envioPara(tel).some((e) => /confirmado/.test(e.texto))).toBe(true);

      const gravado = await sql().agendamento.findUniqueOrThrow({ where: { id: ag.id } });
      await sql().conexaoWhatsapp.update({ where: { estabelecimentoId: idSessao(s) }, data: { proximoEnvioEm: new Date(0) } });
      await rotinas.processarWhatsapp(new Date(gravado.lembreteAgendadoPara!.getTime() + MIN));
      await esperar(() => envioPara(tel).some((e) => /Lembrete/.test(e.texto)));
      expect(envioPara(tel).some((e) => /Lembrete/.test(e.texto))).toBe(true);
    });
  });
});

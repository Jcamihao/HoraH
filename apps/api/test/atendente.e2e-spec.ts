import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FLUXO_PADRAO, normalizarWhatsapp, type Fluxo, type NoMenu } from '@hora-h/shared';
import { TenantContext } from '../src/common/tenant-context';
import { PrismaService } from '../src/prisma/prisma.service';
import { HUMANO_ATIVO_MS, situacaoDoAtendimento } from '../src/whatsapp/humano-ativo';
import { WaAkgFake } from './waakg-fake';
import {
  Ambiente, SalaoPronto, auth, diaFuturo, envWhatsapp, enviarWebhookWa, instante, limparBanco, logarProfissional, montarSalao, subirApp,
} from './helpers';

async function esperar(condicao: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const fim = Date.now() + ms;
  while (!(await condicao()) && Date.now() < fim) await new Promise((r) => setTimeout(r, 25));
}

let seqCelular = 0;
function novoCelular(): string {
  seqCelular += 1;
  return `55119${String(60_000_000 + seqCelular).padStart(8, '0')}`;
}

const MIN = 60_000;
const TEXTO_ATENDENTE = 'Vou chamar uma pessoa do {salao}.';
const TEXTO_ATENDENTE_ESPERADO = 'Vou chamar uma pessoa do Salão Teste.';

describe('Atendente e não lidas (dono)', () => {
  let env: Ambiente;
  let fake: WaAkgFake;
  const sql = () => env.prisma.semTenant;
  const idSessao = (s: SalaoPronto) => s.dono.estabelecimentoId;

  beforeAll(async () => {
    fake = await new WaAkgFake().iniciar();
    env = await subirApp(envWhatsapp(fake.url));
    await limparBanco(env.prisma);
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
  async function clienteDiz(s: SalaoPronto, telefone: string, texto: string): Promise<void> {
    await enviarWebhookWa(env, 'message.received', idSessao(s), {
      from: `${telefone}@s.whatsapp.net`, isGroup: false, chatType: 'PERSONAL', type: 'TEXT', content: texto,
      key: { id: `IN${Math.random()}`, fromMe: false },
    }).expect(200);
  }
  const envioPara = (telefone: string) => fake.envios.filter((e) => e.jid === `${telefone}@s.whatsapp.net`);

  /** Publica o fluxo padrão com a opção "3) Falar com atendente" ligada ao nó atendente. */
  async function publicarComAtendente(s: SalaoPronto): Promise<void> {
    const f = structuredClone(FLUXO_PADRAO) as Fluxo;
    (f.nos[0] as NoMenu).opcoes.push({ rotulo: 'Falar com atendente', destino: 'atendente' });
    f.nos.push({ id: 'atendente', tipo: 'atendente', x: 380, y: 420, texto: TEXTO_ATENDENTE });
    await env.http().put('/api/bot/fluxo').set(s.h).send(f).expect(200);
    await env.http().post('/api/bot/fluxo/publicar').set(s.h).expect(200);
  }

  /** Pedido de atendente feito pelo cliente (escolhe 3 no menu). */
  async function pedirAtendente(s: SalaoPronto, tel: string): Promise<void> {
    await clienteDiz(s, tel, '3');
    await esperar(() => envioPara(tel).some((e) => e.texto === TEXTO_ATENDENTE_ESPERADO));
    fake.envios.length = 0;
  }

  async function lista(s: SalaoPronto, tel: string) {
    return (await env.http().get('/api/conversas').set(s.h).expect(200)).body.find((c: { telefone: string }) => c.telefone === tel);
  }

  async function agendamentoComLembretePendente(s: SalaoPronto, telefone: string, hora = '10:00'): Promise<void> {
    const criado = (await env.http().post('/api/agenda/agendamentos').set(s.h).send({
      profissionalId: s.profId, servicoId: s.servicoId, inicio: instante(s.fuso, diaFuturo(s.fuso, 4, 1), hora),
      nome: 'Cliente do lembrete', whatsapp: telefone,
    }).expect(201)).body;
    await esperar(() => envioPara(telefone).length > 0);
    await sql().agendamento.update({ where: { id: criado.id }, data: { lembreteEnviadoEm: new Date() } });
    fake.envios.length = 0;
  }

  describe('nó atendente', () => {
    it('escolha → texto interpolado; mensagem seguinte fica sem resposta; grava o pedido e aparece como pendente', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await publicarComAtendente(s);
      const tel = novoCelular();
      await clienteDiz(s, tel, '3');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel).map((e) => e.texto)).toEqual([TEXTO_ATENDENTE_ESPERADO]);
      const conversa = await sql().conversaBot.findFirst({ where: { estabelecimentoId: idSessao(s), telefone: tel } });
      expect(conversa).toMatchObject({ estado: 'MENU', dados: {}, atendenteSolicitadoEm: expect.any(Date) });
      expect(await lista(s, tel)).toMatchObject({ humanoAtivo: true, atendentePendente: true });
      fake.envios.length = 0;
      await clienteDiz(s, tel, 'oi, alguém?');
      await new Promise((r) => setTimeout(r, 200));
      expect(envioPara(tel)).toHaveLength(0);
      expect((await env.http().get(`/api/conversas/${tel}/bot`).set(s.h).expect(200)).body.humanoAtivo).toBe(true);
    });

    it('"1" e "2" com lembrete pendente continuam passando durante o pedido', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await publicarComAtendente(s);
      const tel = novoCelular();
      await pedirAtendente(s, tel);
      await agendamentoComLembretePendente(s, tel);
      await clienteDiz(s, tel, '1');
      await esperar(() => envioPara(tel).some((e) => /Confirmado/.test(e.texto)));
      expect(envioPara(tel).some((e) => /Confirmado/.test(e.texto))).toBe(true);
      fake.envios.length = 0;
      await agendamentoComLembretePendente(s, tel, '11:00');
      await clienteDiz(s, tel, '2');
      await esperar(() => envioPara(tel).some((e) => /cancelei/.test(e.texto)));
      expect(envioPara(tel).some((e) => /cancelei/.test(e.texto))).toBe(true);
    });

    it('dono responde → deixa de ser pendente, mas o bot segue calado; Reativar bot → bot volta', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await publicarComAtendente(s);
      const tel = novoCelular();
      await pedirAtendente(s, tel);
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'Oi, sou da loja' }).expect(201);
      await esperar(() => envioPara(tel).some((e) => e.texto === 'Oi, sou da loja')); // o despacho é assíncrono: espera sair antes de limpar
      const depois = await lista(s, tel);
      expect(depois).toMatchObject({ humanoAtivo: true, atendentePendente: false });
      fake.envios.length = 0;
      await clienteDiz(s, tel, 'obrigado');
      await new Promise((r) => setTimeout(r, 200));
      expect(envioPara(tel)).toHaveLength(0);

      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(s.h).expect(201).expect({ humanoAtivo: false, ateEm: null });
      const reativo = await lista(s, tel);
      expect(reativo).toMatchObject({ humanoAtivo: false, atendentePendente: false });
      await clienteDiz(s, tel, 'menu');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel).length).toBeGreaterThan(0);
    });

    it('nó atendente alcançado por cadeia (menu → mensagem → atendente) também dispara', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const f = structuredClone(FLUXO_PADRAO) as Fluxo;
      (f.nos[0] as NoMenu).opcoes.push({ rotulo: 'Cadeia', destino: 'm1' });
      f.nos.push({ id: 'm1', tipo: 'mensagem', x: 0, y: 0, texto: 'Primeiro, uma mensagem.', destino: 'atendente' });
      f.nos.push({ id: 'atendente', tipo: 'atendente', x: 0, y: 0, texto: TEXTO_ATENDENTE });
      await env.http().put('/api/bot/fluxo').set(s.h).send(f).expect(200);
      await env.http().post('/api/bot/fluxo/publicar').set(s.h).expect(200);
      const tel = novoCelular();
      await clienteDiz(s, tel, '3');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel).map((e) => e.texto)).toEqual([`Primeiro, uma mensagem.\n\n${TEXTO_ATENDENTE_ESPERADO}`]);
      expect(await lista(s, tel)).toMatchObject({ humanoAtivo: true, atendentePendente: true });
    });

    it('fluxo só em rascunho ou de outro salão não chega ao cliente', async () => {
      const a = await montarSalao(env);
      const b = await montarSalao(env);
      await ligar(a);
      await ligar(b);
      const f = structuredClone(FLUXO_PADRAO) as Fluxo;
      (f.nos[0] as NoMenu).opcoes.push({ rotulo: 'Falar com atendente', destino: 'atendente' });
      f.nos.push({ id: 'atendente', tipo: 'atendente', x: 0, y: 0, texto: TEXTO_ATENDENTE });
      await env.http().put('/api/bot/fluxo').set(a.h).send(f).expect(200); // A: só rascunho
      await publicarComAtendente(b); // B: publicado
      const tel = novoCelular();
      await clienteDiz(a, tel, '3');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel)[0].texto).toMatch(/^Não entendi\./);
      expect(envioPara(tel).some((e) => /pessoa do/.test(e.texto))).toBe(false);
      expect(await sql().conversaBot.count({ where: { estabelecimentoId: idSessao(a), atendenteSolicitadoEm: { not: null } } })).toBe(0);
    });

    it('pedido do salão A não aparece no contador nem na lista do salão B', async () => {
      const a = await montarSalao(env);
      const b = await montarSalao(env);
      await ligar(a);
      await publicarComAtendente(a);
      const tel = novoCelular();
      await pedirAtendente(a, tel);
      expect((await env.http().get('/api/conversas/nao-lidas').set(a.h).expect(200)).body).toMatchObject({ atendentePendente: 1 });
      expect((await env.http().get('/api/conversas/nao-lidas').set(b.h).expect(200)).body).toEqual({
        total: 0, atendentePendente: 0, ultimaEntradaEm: null, ultimoPedidoEm: null,
      });
      expect((await env.http().get('/api/conversas').set(b.h).expect(200)).body).toEqual([]);
    });

    it('Reativar bot apaga o pedido pendente também do contador', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await publicarComAtendente(s);
      const tel = novoCelular();
      await pedirAtendente(s, tel);
      const antes = (await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body;
      expect(antes.atendentePendente).toBe(1);
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(s.h).expect(201);
      const depois = (await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body;
      expect(depois).toMatchObject({ atendentePendente: 0, ultimoPedidoEm: antes.ultimoPedidoEm }); // o cursor não recua
      // novo pedido depois de reativar volta a valer
      await new Promise((r) => setTimeout(r, 10));
      await clienteDiz(s, tel, 'menu');
      await clienteDiz(s, tel, '3');
      await esperar(async () => (await env.http().get('/api/conversas/nao-lidas').set(s.h)).body.atendentePendente === 1);
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.atendentePendente).toBe(1);
    });

    it('pedir atendente depois de Reativar bot não ressuscita MANUAL antiga: o pedido fica pendente', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await publicarComAtendente(s);
      const tel = novoCelular();
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'Oi, sou da loja' }).expect(201);
      await esperar(() => envioPara(tel).length > 0);
      await new Promise((r) => setTimeout(r, 10));
      await env.http().post(`/api/conversas/${tel}/bot/retomar`).set(s.h).expect(201);
      await new Promise((r) => setTimeout(r, 10));
      fake.envios.length = 0;
      await pedirAtendente(s, tel);
      expect(await lista(s, tel)).toMatchObject({ humanoAtivo: true, atendentePendente: true });
      expect(await sql().conversaBot.findFirst({ where: { estabelecimentoId: idSessao(s), telefone: tel } })).toMatchObject({ botRetomadoEm: expect.any(Date) });
    });

    it('ultimoPedidoEm é cursor: continua devolvendo o último pedido mesmo depois das 4 h', async () => {
      const s = await montarSalao(env);
      const tel = novoCelular();
      const antigo = new Date(Date.now() - 6 * 60 * MIN);
      await sql().conversaBot.create({ data: { estabelecimentoId: idSessao(s), telefone: tel, estado: 'MENU', dados: {}, atendenteSolicitadoEm: antigo } });
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body).toMatchObject({
        atendentePendente: 0, ultimoPedidoEm: antigo.toISOString(),
      });
    });

    it('pedido antigo (mais de 4 h) não cala nem fica pendente', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await publicarComAtendente(s);
      const tel = novoCelular();
      await pedirAtendente(s, tel);
      await sql().conversaBot.updateMany({
        where: { estabelecimentoId: idSessao(s), telefone: tel }, data: { atendenteSolicitadoEm: new Date(Date.now() - 4 * 60 * MIN - MIN) },
      });
      expect(await lista(s, tel)).toMatchObject({ humanoAtivo: false, atendentePendente: false });
      await clienteDiz(s, tel, 'menu');
      await esperar(() => envioPara(tel).length > 0);
      expect(envioPara(tel).length).toBeGreaterThan(0);
    });
  });

  describe('situacaoDoAtendimento (regra única): fronteiras de tempo', () => {
    const AGORA = new Date('2026-11-14T15:00:00.000Z');
    const antes = (ms: number) => new Date(AGORA.getTime() - ms);
    async function situacao(s: SalaoPronto, tel: string) {
      return env.app.get(TenantContext).executarComo(idSessao(s), () => situacaoDoAtendimento(env.app.get(PrismaService), [tel], AGORA));
    }
    async function conversa(s: SalaoPronto, tel: string, dados: { pedido?: Date; retomada?: Date }) {
      await sql().conversaBot.create({ data: {
        estabelecimentoId: idSessao(s), telefone: tel, estado: 'MENU', dados: {},
        atendenteSolicitadoEm: dados.pedido, botRetomadoEm: dados.retomada,
      } });
    }
    async function manual(s: SalaoPronto, tel: string, quando: Date) {
      await sql().mensagemLog.create({ data: {
        estabelecimentoId: idSessao(s), telefone: tel, texto: 'm', tipo: 'MANUAL', direcao: 'ENVIADA', status: 'ENVIADA', createdAt: quando,
      } });
    }

    it('pedido com exatamente 4 h vale; 1 ms a mais não', async () => {
      const s = await montarSalao(env);
      const t1 = novoCelular();
      const t2 = novoCelular();
      await conversa(s, t1, { pedido: antes(HUMANO_ATIVO_MS) });
      await conversa(s, t2, { pedido: antes(HUMANO_ATIVO_MS + 1) });
      expect((await situacao(s, t1)).get(t1)).toEqual({ ateEm: AGORA, pedidoPendente: true });
      expect((await situacao(s, t2)).has(t2)).toBe(false);
    });

    it('MANUAL com exatamente 4 h vale; 1 ms a mais não', async () => {
      const s = await montarSalao(env);
      const t1 = novoCelular();
      const t2 = novoCelular();
      await manual(s, t1, antes(HUMANO_ATIVO_MS));
      await manual(s, t2, antes(HUMANO_ATIVO_MS + 1));
      expect((await situacao(s, t1)).get(t1)).toEqual({ ateEm: AGORA, pedidoPendente: false });
      expect((await situacao(s, t2)).has(t2)).toBe(false);
    });

    it('retomada vence o empate de milissegundo (pedido e MANUAL); 1 ms depois da retomada volta a valer', async () => {
      const s = await montarSalao(env);
      const t1 = novoCelular();
      const t2 = novoCelular();
      const t3 = novoCelular();
      const instante1 = antes(60_000);
      await conversa(s, t1, { pedido: instante1, retomada: instante1 });
      await manual(s, t1, instante1);
      expect((await situacao(s, t1)).has(t1)).toBe(false);
      await conversa(s, t2, { pedido: new Date(instante1.getTime() + 1), retomada: instante1 });
      expect((await situacao(s, t2)).get(t2)?.pedidoPendente).toBe(true);
      await conversa(s, t3, { retomada: instante1 });
      await manual(s, t3, new Date(instante1.getTime() + 1));
      expect((await situacao(s, t3)).get(t3)).toMatchObject({ pedidoPendente: false });
      expect((await situacao(s, t3)).has(t3)).toBe(true);
    });

    it('pedido e MANUAL: o mais recente define até quando; MANUAL depois do pedido encerra o pendente, antes não', async () => {
      const s = await montarSalao(env);
      const t1 = novoCelular();
      const t2 = novoCelular();
      const t3 = novoCelular();
      // MANUAL (-2 h) antes do pedido (-1 h): pendente, silêncio até pedido + 4 h
      await manual(s, t1, antes(2 * 3_600_000));
      await conversa(s, t1, { pedido: antes(3_600_000) });
      expect((await situacao(s, t1)).get(t1)).toEqual({ ateEm: new Date(AGORA.getTime() - 3_600_000 + HUMANO_ATIVO_MS), pedidoPendente: true });
      // pedido (-2 h) e MANUAL depois (-1 h): não pendente, silêncio até MANUAL + 4 h
      await conversa(s, t2, { pedido: antes(2 * 3_600_000) });
      await manual(s, t2, antes(3_600_000));
      expect((await situacao(s, t2)).get(t2)).toEqual({ ateEm: new Date(AGORA.getTime() - 3_600_000 + HUMANO_ATIVO_MS), pedidoPendente: false });
      // pedido vencido (-5 h) e MANUAL válida (-1 h): só a MANUAL conta
      await conversa(s, t3, { pedido: antes(5 * 3_600_000) });
      await manual(s, t3, antes(3_600_000));
      expect((await situacao(s, t3)).get(t3)).toEqual({ ateEm: new Date(AGORA.getTime() - 3_600_000 + HUMANO_ATIVO_MS), pedidoPendente: false });
    });
  });

  describe('GET /api/conversas/nao-lidas e POST /api/conversas/:telefone/lida', () => {
    it('rota fixa não cai em :telefone; conta só RECEBIDA; zera com lida; nova mensagem volta a contar', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body).toEqual({
        total: 0, atendentePendente: 0, ultimaEntradaEm: null, ultimoPedidoEm: null,
      });
      await clienteDiz(s, tel, 'oi');
      await clienteDiz(s, tel, 'tudo bem?');
      await esperar(() => envioPara(tel).length > 0);
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'Oi' }).expect(201);
      const antes = (await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body;
      expect(antes.total).toBe(2); // as duas RECEBIDA; ENVIADA não conta
      expect(antes.ultimaEntradaEm).toEqual(expect.any(String));
      expect(await lista(s, tel)).toMatchObject({ naoLidas: 2 });

      await env.http().post(`/api/conversas/${tel}/lida`).set(s.h).expect(204);
      await env.http().post(`/api/conversas/${tel}/lida`).set(s.h).expect(204); // idempotente
      const zerado = (await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body;
      expect(zerado.total).toBe(0);
      expect(zerado.ultimaEntradaEm).toBe(antes.ultimaEntradaEm); // cursor não recua
      expect(await lista(s, tel)).toMatchObject({ naoLidas: 0 });

      await new Promise((r) => setTimeout(r, 10));
      await clienteDiz(s, tel, 'mais uma');
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(1);
      await env.http().post(`/api/conversas/${tel}/lida`).set(s.h).expect(204); // ler de novo avança a marca (update, não só create)
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(0);
      expect(await lista(s, tel)).toMatchObject({ naoLidas: 0 });
    });

    it('vários POST lida ao mesmo tempo para uma conversa nova: todos 204, uma só linha', async () => {
      const s = await montarSalao(env);
      const tel = novoCelular();
      const respostas = await Promise.all(Array.from({ length: 12 }, () => env.http().post(`/api/conversas/${tel}/lida`).set(s.h)));
      expect(respostas.map((r) => r.status)).toEqual(Array(12).fill(204));
      expect(await sql().conversaLida.count({ where: { estabelecimentoId: idSessao(s), telefone: tel } })).toBe(1);
    });

    it('pedido de atendente aparece em ultimoPedidoEm e em atendentePendente; resposta do dono zera o pendente', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      await publicarComAtendente(s);
      const tel = novoCelular();
      await pedirAtendente(s, tel);
      const r = (await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body;
      expect(r).toMatchObject({ atendentePendente: 1, ultimoPedidoEm: expect.any(String) });
      await env.http().post(`/api/conversas/${tel}/mensagens`).set(s.h).send({ texto: 'Já vou' }).expect(201);
      const depois = (await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body;
      expect(depois).toMatchObject({ atendentePendente: 0, ultimoPedidoEm: r.ultimoPedidoEm });
    });

    it('isolamento: salão B não vê nem zera as não lidas do salão A', async () => {
      const a = await montarSalao(env);
      const b = await montarSalao(env);
      await ligar(a);
      const tel = novoCelular();
      await clienteDiz(a, tel, 'oi do salão A');
      expect((await env.http().get('/api/conversas/nao-lidas').set(b.h).expect(200)).body.total).toBe(0);
      await env.http().post(`/api/conversas/${tel}/lida`).set(b.h).expect(204);
      expect((await env.http().get('/api/conversas/nao-lidas').set(a.h).expect(200)).body.total).toBe(1);
      expect(await sql().conversaLida.count({ where: { estabelecimentoId: idSessao(a), telefone: tel } })).toBe(0);
    });

    it('profissional leva 403 nas duas rotas; sem login 401; telefone inválido 400', async () => {
      const s = await montarSalao(env);
      const tokenProf = await logarProfissional(env, s.h, s.profId);
      await env.http().get('/api/conversas/nao-lidas').set(auth(tokenProf)).expect(403);
      await env.http().post(`/api/conversas/${novoCelular()}/lida`).set(auth(tokenProf)).expect(403);
      await env.http().get('/api/conversas/nao-lidas').expect(401);
      await env.http().post(`/api/conversas/${novoCelular()}/lida`).expect(401);
      await env.http().post('/api/conversas/123/lida').set(s.h).expect(400);
    });

    it('modo restrito: ler o contador e marcar como lida continuam valendo', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await clienteDiz(s, tel, 'oi');
      await sql().assinatura.update({ where: { estabelecimentoId: idSessao(s) }, data: { status: 'BLOQUEADA' } });
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(1);
      await env.http().post(`/api/conversas/${tel}/lida`).set(s.h).expect(204);
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(0);
    });

    it('backfill: histórico que já existia nasce lido; mensagem depois do backfill conta', async () => {
      const s = await montarSalao(env);
      await ligar(s);
      const tel = novoCelular();
      await sql().mensagemLog.create({ data: {
        estabelecimentoId: idSessao(s), telefone: tel, texto: 'histórico antigo', tipo: 'BOT', direcao: 'RECEBIDA', status: 'ENTREGUE',
        createdAt: new Date(Date.now() - 60 * MIN),
      } });
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(1);
      // Mesmo SQL da migração (bloco marcado com "-- BACKFILL"), rodado de novo aqui depois do histórico.
      const migracao = readFileSync(join(__dirname, '..', 'prisma', 'migrations', '20261114200000_atendente_nao_lidas', 'migration.sql'), 'utf8');
      const backfill = migracao.slice(migracao.indexOf('-- BACKFILL')).split('\n').slice(1).join('\n');
      await new Promise((r) => setTimeout(r, 20));
      await sql().$executeRawUnsafe(backfill);
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(0);
      await new Promise((r) => setTimeout(r, 20));
      await clienteDiz(s, tel, 'chegou depois');
      expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(1);
    });
  });

  it('normaliza o telefone da rota de leitura como as outras rotas', async () => {
    const s = await montarSalao(env);
    const tel = normalizarWhatsapp('(11) 98888-7777')!;
    await sql().mensagemLog.create({ data: {
      estabelecimentoId: idSessao(s), telefone: tel, texto: 'x', tipo: 'BOT', direcao: 'RECEBIDA', status: 'ENTREGUE',
    } });
    await env.http().post('/api/conversas/(11) 98888-7777/lida').set(s.h).expect(204);
    expect((await env.http().get('/api/conversas/nao-lidas').set(s.h).expect(200)).body.total).toBe(0);
  });
});

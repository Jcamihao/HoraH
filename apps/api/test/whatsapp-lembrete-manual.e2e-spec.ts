import { DateTime } from 'luxon';
import { WaAkgFake } from './waakg-fake';
import {
  Ambiente, agendamentoDireto, auth, diaFuturo, enviarWebhookWa, envWhatsapp, instante, limparBanco, logarProfissional, montarSalao,
  novoProfissional, SalaoPronto, subirApp,
} from './helpers';

async function esperar(condicao: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const fim = Date.now() + ms;
  while (!(await condicao()) && Date.now() < fim) await new Promise((r) => setTimeout(r, 25));
}
const MIN = 60_000;
const H = 3_600_000;

describe('WhatsApp: botão "Enviar lembrete agora" (lembrete manual)', () => {
  let env: Ambiente;
  let fake: WaAkgFake;
  const sql = () => env.prisma.semTenant;
  const rota = (id: string) => `/api/agenda/agendamentos/${id}/lembrete`;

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

  const idSessao = (s: SalaoPronto) => s.dono.estabelecimentoId;
  async function ligar(s: SalaoPronto): Promise<void> {
    await env.http().post('/api/whatsapp/conectar').set(s.h).expect(200);
    fake.conectar(idSessao(s));
    await enviarWebhookWa(env, 'connection.update', idSessao(s), { status: 'CONNECTED', qr: null }).expect(200);
  }
  /** Agendamento futuro (4 dias, 10:00) gravado direto no banco, do profissional informado. */
  async function agendar(s: SalaoPronto, profId = s.profId, status: 'AGENDADO' | 'CANCELADO' = 'AGENDADO', inicio?: Date) {
    const alvo = inicio ?? new Date(instante(s.fuso, diaFuturo(s.fuso, 4, 1), '10:00'));
    return agendamentoDireto(env, { ...s, profId }, alvo, { status });
  }
  const lembretesManuais = (agendamentoId: string) =>
    sql().mensagemLog.findMany({ where: { agendamentoId, tipo: 'LEMBRETE', chave: { startsWith: 'lembrete-manual:' } } });

  it('sucesso: enfileira e envia na hora, grava lembreteEnviadoEm e usa chave manual', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const ag = await agendar(s);
    const r = await env.http().post(rota(ag.id)).set(s.h).send({}).expect(200);
    expect(r.body).toEqual({ enfileirado: true });
    await esperar(() => fake.envios.some((e) => e.sessionId === idSessao(s) && /Lembrete/.test(e.texto)));
    expect(fake.envios.filter((e) => e.sessionId === idSessao(s) && /Lembrete/.test(e.texto))).toHaveLength(1);
    const atual = await sql().agendamento.findUniqueOrThrow({ where: { id: ag.id } });
    expect(atual.lembreteEnviadoEm).not.toBeNull();
    expect(await lembretesManuais(ag.id)).toHaveLength(1);
  });

  it('profissional: envia no próprio agendamento; agendamento de outro profissional vira 404', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const outroId = await novoProfissional(env, s.h, 'Prof Dois', [{ servicoId: s.servicoId, precoCentavos: 5000 }]);
    const tokenProf = await logarProfissional(env, s.h, s.profId);
    const meu = await agendar(s, s.profId, 'AGENDADO', new Date(Date.now() + 5 * 24 * H));
    const alheio = await agendar(s, outroId, 'AGENDADO', new Date(Date.now() + 6 * 24 * H));
    await env.http().post(rota(meu.id)).set(auth(tokenProf)).send({}).expect(200);
    const naoEncontrado = await env.http().post(rota(alheio.id)).set(auth(tokenProf)).send({}).expect(404);
    expect(naoEncontrado.body.message).toBe('Agendamento não encontrado.');
  });

  it('409 quando o agendamento não está AGENDADO (cancelado)', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const ag = await agendar(s, s.profId, 'CANCELADO');
    const r = await env.http().post(rota(ag.id)).set(s.h).send({}).expect(409);
    expect(r.body.message).toBe('Só dá para lembrar um agendamento que ainda está agendado.');
  });

  it('409 quando o horário já começou', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const ag = await agendar(s, s.profId, 'AGENDADO', new Date(Date.now() - H));
    const r = await env.http().post(rota(ag.id)).set(s.h).send({}).expect(409);
    expect(r.body.message).toBe('Esse horário já começou.');
  });

  it('409 quando o salão não tem WhatsApp conectado', async () => {
    const s = await montarSalao(env); // sem ligar: sem ConexaoWhatsapp conectada
    const ag = await agendar(s);
    const r = await env.http().post(rota(ag.id)).set(s.h).send({}).expect(409);
    expect(r.body.message).toBe('O WhatsApp do salão não está conectado.');
    expect(await lembretesManuais(ag.id)).toHaveLength(0);
  });

  it('409 quando a conexão do WhatsApp existe mas caiu (não está CONECTADA)', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    await sql().conexaoWhatsapp.update({ where: { estabelecimentoId: idSessao(s) }, data: { status: 'DESCONECTADA' } });
    const ag = await agendar(s);
    const r = await env.http().post(rota(ag.id)).set(s.h).send({}).expect(409);
    expect(r.body.message).toBe('O WhatsApp do salão não está conectado.');
    expect(await lembretesManuais(ag.id)).toHaveLength(0);
  });

  it('429 quando já saiu um lembrete para o agendamento nos últimos 5 minutos', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const ag = await agendar(s);
    await env.http().post(rota(ag.id)).set(s.h).send({}).expect(200);
    const r = await env.http().post(rota(ag.id)).set(s.h).send({}).expect(429);
    expect(r.body.message).toBe('Um lembrete acabou de ser enviado. Espere alguns minutos para enviar de novo.');
    expect(await lembretesManuais(ag.id)).toHaveLength(1);
  });

  it('chave manual não colide com a automática: lembrete antigo de 24 h não impede o manual', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const ag = await agendar(s);
    // Lembrete automático de 10 min atrás (fora da janela de 5 min) com a chave do job de 24 h.
    await sql().mensagemLog.create({
      data: {
        estabelecimentoId: idSessao(s), direcao: 'ENVIADA', tipo: 'LEMBRETE', status: 'ENVIADA', telefone: '5511987654321',
        texto: 'automatico', chave: `lembrete:${ag.id}:${ag.inicio.getTime()}`, agendamentoId: ag.id,
        createdAt: new Date(Date.now() - 10 * MIN),
      },
    });
    await env.http().post(rota(ag.id)).set(s.h).send({}).expect(200);
    expect(await lembretesManuais(ag.id)).toHaveLength(1);
  });

  it('agendamento de outro salão vira 404 e nada é enviado nem gravado (isolamento entre salões)', async () => {
    const a = await montarSalao(env);
    const b = await montarSalao(env);
    await ligar(a);
    await ligar(b);
    const agA = await agendar(a);
    const r = await env.http().post(rota(agA.id)).set(b.h).send({}).expect(404);
    expect(r.body.message).toBe('Agendamento não encontrado.');
    expect(await sql().mensagemLog.count({ where: { agendamentoId: agA.id, tipo: 'LEMBRETE' } })).toBe(0);
    expect((await sql().agendamento.findUniqueOrThrow({ where: { id: agA.id } })).lembreteEnviadoEm).toBeNull();
    // o dono do salão certo segue podendo enviar
    await env.http().post(rota(agA.id)).set(a.h).send({}).expect(200);
  });

  it('assinatura em modo restrito bloqueia o envio (402) e nada é enviado', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const ag = await agendar(s);
    await sql().assinatura.update({ where: { estabelecimentoId: idSessao(s) }, data: { status: 'BLOQUEADA' } });
    const r = await env.http().post(rota(ag.id)).set(s.h).send({}).expect(402);
    expect(r.body.code).toBe('ASSINATURA_RESTRITA');
    expect(await lembretesManuais(ag.id)).toHaveLength(0);
  });

  it('lembreteEnviadoEm: não sobrescreve o valor que já existia', async () => {
    const s = await montarSalao(env);
    await ligar(s);
    const ag = await agendar(s);
    const antes = new Date(Date.now() - 2 * H);
    await sql().agendamento.update({ where: { id: ag.id }, data: { lembreteEnviadoEm: antes } });
    await env.http().post(rota(ag.id)).set(s.h).send({}).expect(200);
    const atual = await sql().agendamento.findUniqueOrThrow({ where: { id: ag.id } });
    expect(atual.lembreteEnviadoEm?.getTime()).toBe(antes.getTime());
  });
});

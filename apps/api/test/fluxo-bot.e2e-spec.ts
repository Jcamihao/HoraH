import { FLUXO_PADRAO, type Fluxo, type NoMenu } from '@hora-h/shared';
import {
  Ambiente, Sessao, auth, cadastrarDono, limparBanco, logarProfissional, montarSalao, subirApp,
} from './helpers';

/** Fluxo válido diferente do padrão: 3 opções (a 3 é resposta fixa) e um texto editado. */
function fluxoEditado(): Fluxo {
  const f = structuredClone(FLUXO_PADRAO);
  const menu = f.nos[0] as NoMenu;
  menu.texto = 'Oi, bem-vindo ao {salao}. Escolha:';
  menu.opcoes.push({ rotulo: 'Endereço', destino: 'endereco' });
  f.nos.push({ id: 'endereco', tipo: 'mensagem', x: 380, y: 420, texto: 'Rua das Flores, 100', destino: null });
  return f;
}

describe('Fluxo do bot: editor (dono)', () => {
  let env: Ambiente;

  beforeAll(async () => {
    env = await subirApp();
    await limparBanco(env.prisma);
  });
  afterAll(async () => {
    await env.fechar();
  });

  const rota = '/api/bot/fluxo';

  it('sem login: 401', async () => {
    await env.http().get(rota).expect(401);
  });

  it('GET sem nada salvo devolve o fluxo padrão', async () => {
    const s = await cadastrarDono(env);
    const r = await env.http().get(rota).set(auth(s.token)).expect(200);
    expect(r.body).toEqual({ fluxo: FLUXO_PADRAO, temRascunho: false, publicadoEm: null, usandoPadrao: true });
  });

  it('profissional leva 403 em todas as rotas', async () => {
    const salao = await montarSalao(env);
    const tokenProf = await logarProfissional(env, salao.h, salao.profId);
    const h = auth(tokenProf);
    await env.http().get(rota).set(h).expect(403);
    await env.http().put(rota).set(h).send(FLUXO_PADRAO).expect(403);
    await env.http().post(`${rota}/publicar`).set(h).expect(403);
    await env.http().post(`${rota}/descartar`).set(h).expect(403);
    await env.http().post(`${rota}/padrao`).set(h).expect(403);
  });

  it('PUT inválido: 400 com a lista de erros em português', async () => {
    const s = await cadastrarDono(env);
    const ruim = fluxoEditado();
    (ruim.nos[0] as NoMenu).texto = 'Oi {nome_inventado}';
    const r = await env.http().put(rota).set(auth(s.token)).send(ruim).expect(400);
    expect(r.body.message).toContain('variável desconhecida {nome_inventado}');
    await env.http().put(rota).set(auth(s.token)).send({ versao: 1, inicio: 'x', nos: [] }).expect(400);
    await env.http().put(rota).set(auth(s.token)).send('texto solto').expect(400);
  });

  it('PUT válido grava o rascunho; GET devolve o rascunho; o publicado continua o padrão', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    const editado = fluxoEditado();
    const put = await env.http().put(rota).set(h).send(editado).expect(200);
    expect(put.body).toEqual({ fluxo: editado, temRascunho: true, publicadoEm: null, usandoPadrao: true });
    const get = await env.http().get(rota).set(h).expect(200);
    expect(get.body.fluxo).toEqual(editado);
    expect(get.body.temRascunho).toBe(true);
  });

  it('publicar copia o rascunho para o publicado e apaga o rascunho', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    const editado = fluxoEditado();
    await env.http().put(rota).set(h).send(editado).expect(200);
    const r = await env.http().post(`${rota}/publicar`).set(h).expect(200);
    expect(r.body.fluxo).toEqual(editado);
    expect(r.body.temRascunho).toBe(false);
    expect(r.body.usandoPadrao).toBe(false);
    expect(typeof r.body.publicadoEm).toBe('string');
    expect(new Date(r.body.publicadoEm).toISOString()).toBe(r.body.publicadoEm);
  });

  it('publicar sem rascunho: 400', async () => {
    const s = await cadastrarDono(env);
    await env.http().post(`${rota}/publicar`).set(auth(s.token)).expect(400);
  });

  it('descartar apaga o rascunho e volta ao publicado', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    const publicado = fluxoEditado();
    await env.http().put(rota).set(h).send(publicado).expect(200);
    await env.http().post(`${rota}/publicar`).set(h).expect(200);

    const outro = structuredClone(publicado);
    (outro.nos[0] as NoMenu).texto = 'Rascunho que vai sumir';
    await env.http().put(rota).set(h).send(outro).expect(200);
    const r = await env.http().post(`${rota}/descartar`).set(h).expect(200);
    expect(r.body.fluxo).toEqual(publicado);
    expect(r.body.temRascunho).toBe(false);
    expect(r.body.usandoPadrao).toBe(false);
    expect(r.body.publicadoEm).not.toBeNull();
  });

  it('padrao zera publicado e rascunho', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    await env.http().put(rota).set(h).send(fluxoEditado()).expect(200);
    await env.http().post(`${rota}/publicar`).set(h).expect(200);
    await env.http().put(rota).set(h).send(fluxoEditado()).expect(200);
    const r = await env.http().post(`${rota}/padrao`).set(h).expect(200);
    expect(r.body).toEqual({ fluxo: FLUXO_PADRAO, temRascunho: false, publicadoEm: null, usandoPadrao: true });
  });

  it('ISOLAMENTO: o salão B nunca vê nem altera o fluxo do salão A', async () => {
    const a = await cadastrarDono(env);
    const b = await cadastrarDono(env);
    const hA = auth(a.token);
    const hB = auth(b.token);

    // A publica um fluxo e deixa outro rascunho.
    await env.http().put(rota).set(hA).send(fluxoEditado()).expect(200);
    await env.http().post(`${rota}/publicar`).set(hA).expect(200);
    const rascunhoA = structuredClone(fluxoEditado());
    (rascunhoA.nos[0] as NoMenu).texto = 'Rascunho só do A';
    await env.http().put(rota).set(hA).send(rascunhoA).expect(200);

    // B não vê nada do A.
    const vistoPorB = await env.http().get(rota).set(hB).expect(200);
    expect(vistoPorB.body).toEqual({ fluxo: FLUXO_PADRAO, temRascunho: false, publicadoEm: null, usandoPadrao: true });

    // B mexe no próprio fluxo e nas ações: nada do A muda.
    await env.http().put(rota).set(hB).send(FLUXO_PADRAO).expect(200);
    await env.http().post(`${rota}/descartar`).set(hB).expect(200);
    await env.http().post(`${rota}/padrao`).set(hB).expect(200);
    await env.http().post(`${rota}/publicar`).set(hB).expect(400); // B não tinha rascunho com conteúdo novo

    const deA = await env.http().get(rota).set(hA).expect(200);
    expect(deA.body.fluxo).toEqual(rascunhoA);
    expect(deA.body.temRascunho).toBe(true);
    expect(deA.body.usandoPadrao).toBe(false);
    expect(deA.body.publicadoEm).not.toBeNull();

    // A publicar/descartar não depende de B: o publicado de A segue o que ele publicou.
    await env.http().post(`${rota}/descartar`).set(hA).expect(200);
    const depoisDescartar = await env.http().get(rota).set(hA).expect(200);
    expect(depoisDescartar.body.fluxo).toEqual(fluxoEditado());
  });

  it('modo restrito (assinatura bloqueada): escrever é 402 e nada muda; ler segue valendo', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    await env.http().put(rota).set(h).send(fluxoEditado()).expect(200);
    await env.prisma.semTenant.assinatura.update({ where: { estabelecimentoId: s.estabelecimentoId }, data: { status: 'BLOQUEADA' } });
    const outro = fluxoEditado();
    (outro.nos[0] as NoMenu).texto = 'Não pode gravar';
    for (const r of [
      env.http().put(rota).set(h).send(outro),
      env.http().post(`${rota}/publicar`).set(h),
      env.http().post(`${rota}/descartar`).set(h),
      env.http().post(`${rota}/padrao`).set(h),
    ]) {
      const res = await r.expect(402);
      expect(res.body.code).toBe('ASSINATURA_RESTRITA');
    }
    const lido = await env.http().get(rota).set(h).expect(200);
    expect(lido.body.fluxo).toEqual(fluxoEditado());
    expect(lido.body.temRascunho).toBe(true);
  });

  it('corpo com campo extra (raiz, nó ou opção) é recusado e nada é gravado', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    const outroSalao = await cadastrarDono(env);
    const comRaiz = { ...fluxoEditado(), estabelecimentoId: outroSalao.estabelecimentoId, id: 'x' };
    const comNo = fluxoEditado();
    (comNo.nos[1] as unknown as Record<string, unknown>)['estabelecimentoId'] = outroSalao.estabelecimentoId;
    const comOpcao = fluxoEditado();
    (comOpcao.nos[0] as unknown as { opcoes: Record<string, unknown>[] }).opcoes[0]['js'] = 'alert(1)';
    for (const corpo of [comRaiz, comNo, comOpcao]) {
      const r = await env.http().put(rota).set(h).send(corpo).expect(400);
      expect(r.body.message).toContain('não existe');
    }
    expect(await env.prisma.semTenant.fluxoBot.count({ where: { estabelecimentoId: { in: [s.estabelecimentoId, outroSalao.estabelecimentoId] } } })).toBe(0);
  });

  it('JSON com __proto__ e constructor: 400', async () => {
    const s = await cadastrarDono(env);
    const bruto = JSON.stringify(fluxoEditado()).replace('"versao":1', '"__proto__":{"admin":true},"constructor":{"x":1},"versao":1');
    const r = await env.http().put(rota).set(auth(s.token)).set('Content-Type', 'application/json').send(bruto).expect(400);
    expect(r.body.message).toContain('"__proto__"');
    expect(await env.prisma.semTenant.fluxoBot.count({ where: { estabelecimentoId: s.estabelecimentoId } })).toBe(0);
  });

  it('limites: 31 nós, texto de 801 caracteres, 10 opções e corpo gigante são recusados', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    const trintaEUm = fluxoEditado();
    for (let i = 0; i < 27; i += 1) trintaEUm.nos.push({ id: `n${i}`, tipo: 'mensagem', x: 0, y: 0, texto: 'oi', destino: null });
    expect(trintaEUm.nos).toHaveLength(31);
    await env.http().put(rota).set(h).send(trintaEUm).expect(400);

    const longo = fluxoEditado();
    (longo.nos[3] as unknown as { texto: string }).texto = 'a'.repeat(801);
    await env.http().put(rota).set(h).send(longo).expect(400);

    const dezOpcoes = fluxoEditado();
    (dezOpcoes.nos[0] as NoMenu).opcoes = Array.from({ length: 10 }, (_, i) => ({ rotulo: `Op ${i}`, destino: 'endereco' }));
    await env.http().put(rota).set(h).send(dezOpcoes).expect(400);

    const gigante = fluxoEditado();
    (gigante.nos[0] as unknown as { lixo: string }).lixo = 'x'.repeat(300_000);
    await env.http().put(rota).set(h).send(gigante).expect(413);

    expect(await env.prisma.semTenant.fluxoBot.count({ where: { estabelecimentoId: s.estabelecimentoId } })).toBe(0);
  });

  it('mensagem de erro com muitos problemas é cortada em 10', async () => {
    const s = await cadastrarDono(env);
    const f = fluxoEditado();
    f.nos.push(...Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, tipo: 'mensagem' as const, x: 0, y: 0, texto: '{ruim}', destino: null })));
    const r = await env.http().put(rota).set(auth(s.token)).send(f).expect(400);
    expect(r.body.message).toMatch(/e mais \d+ erros/);
  });

  it('texto do dono é guardado e devolvido exatamente como veio (texto puro, nada interpretado)', async () => {
    const s = await cadastrarDono(env);
    const h = auth(s.token);
    const f = fluxoEditado();
    (f.nos[3] as unknown as { texto: string }).texto = '<script>alert(1)</script> *negrito* $(rm -rf /) `crase` {salao}\nlinha 2';
    const put = await env.http().put(rota).set(h).send(f).expect(200);
    expect(put.body.fluxo).toEqual(f);
    const noBanco = await env.prisma.semTenant.fluxoBot.findFirstOrThrow({ where: { estabelecimentoId: s.estabelecimentoId } });
    expect(noBanco.rascunho).toEqual(f);
  });

  it('banco: uma linha por salão, e apagar o salão apaga o fluxo (cascata)', async () => {
    const a = await cadastrarDono(env);
    const b = await cadastrarDono(env);
    await env.http().put(rota).set(auth(a.token)).send(fluxoEditado()).expect(200);
    await env.http().put(rota).set(auth(a.token)).send(fluxoEditado()).expect(200); // upsert: segue 1 linha
    await env.http().put(rota).set(auth(b.token)).send(fluxoEditado()).expect(200);
    const db = env.prisma.semTenant;
    expect(await db.fluxoBot.count({ where: { estabelecimentoId: a.estabelecimentoId } })).toBe(1);
    expect(await db.fluxoBot.count({ where: { estabelecimentoId: b.estabelecimentoId } })).toBe(1);
    await expect(db.fluxoBot.create({ data: { estabelecimentoId: a.estabelecimentoId } })).rejects.toThrow();
    await db.estabelecimento.delete({ where: { id: a.estabelecimentoId } });
    expect(await db.fluxoBot.count({ where: { estabelecimentoId: a.estabelecimentoId } })).toBe(0);
    expect(await db.fluxoBot.count({ where: { estabelecimentoId: b.estabelecimentoId } })).toBe(1);
  });

  it('sem publicado, publicadoEm nunca aparece (usa o padrão), mesmo com sobra no banco', async () => {
    const s = await cadastrarDono(env);
    await env.prisma.semTenant.fluxoBot.create({ data: { estabelecimentoId: s.estabelecimentoId, publicadoEm: new Date() } });
    const r = await env.http().get(rota).set(auth(s.token)).expect(200);
    expect(r.body).toEqual({ fluxo: FLUXO_PADRAO, temRascunho: false, publicadoEm: null, usandoPadrao: true });
  });
});

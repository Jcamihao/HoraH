import { ForbiddenException, HttpException, Injectable, Logger } from '@nestjs/common';
import { DateTime } from 'luxon';
import { FLUXO_PADRAO, OrigemAgendamento, TEXTOS_PADRAO_AGENDAR, TEXTOS_PADRAO_MEUS, type Fluxo, type NoFluxo, type NoMenu, type TextosAgendar, type TextosMeus } from '@hora-h/shared';
import { AgendaService, type Salao } from '../agenda/agenda.service';
import { hojeNoFuso } from '../agenda/tempo';
import { TenantContext } from '../common/tenant-context';
import { comTenant, PrismaService } from '../prisma/prisma.service';
import { FluxoBotService } from '../fluxo-bot/fluxo-bot.service';
import { quandoPorExtenso } from './mensagens';
import { WhatsappService } from './whatsapp.service';

/** Depois de tanto tempo sem mensagem a conversa volta ao menu. */
export const EXPIRA_CONVERSA_MS = 30 * 60_000;
const MAX_HORARIOS = 20;
const MAX_DIAS = 7;
const MAX_MEUS = 5;

type Estado = 'MENU' | 'PROF' | 'SERV' | 'DIA' | 'HORA' | 'NOME' | 'CONFIRMAR' | 'MEUS' | 'ACAO' | 'REM_DIA' | 'REM_HORA' | 'REM_CONFIRMAR';

interface Dados {
  no?: string;
  origem?: string;
  /** O que cada número da lista atual significa (id, data ou instante). */
  opcoes?: string[];
  profissionalId?: string;
  servicoId?: string;
  duracaoMin?: number;
  data?: string;
  inicio?: string;
  nome?: string;
  agendamentoId?: string;
}

interface Resposta {
  texto: string;
  estado: Estado;
  dados: Dados;
  /** Nó "atendente": o cliente pediu uma pessoa (grava atendenteSolicitadoEm). */
  pedidoAtendente?: boolean;
}

const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const SIM = new Set(['1', 'sim', 's', 'confirmo', 'confirmar', 'ok']);
const NAO = new Set(['2', 'nao', 'n', 'cancelar', 'cancela']);

const reais = (c: number) => (c % 100 === 0 ? `R$ ${c / 100}` : `R$ ${(c / 100).toFixed(2).replace('.', ',')}`);
type Textos = { agendar: Required<TextosAgendar>; meus: Required<TextosMeus> };
const interpolar = (texto: string, valores: Record<string, string | undefined>): string =>
  texto.replace(/\{(salao|nome|profissional|servico|quando|preco)\}/g, (_, chave: string) => valores[chave] ?? '');
function textosDoFluxo(fluxo: Fluxo): Textos {
  const agendar = fluxo.nos.find((n) => n.tipo === 'agendar');
  const meus = fluxo.nos.find((n) => n.tipo === 'meus');
  const mesclar = <T extends object>(padrao: T, custom: Partial<T> | undefined): T => {
    const resultado = { ...padrao };
    for (const chave of Object.keys(resultado) as (keyof T)[]) {
      const valor = custom?.[chave];
      if (typeof valor === 'string' && valor.trim()) resultado[chave] = valor as T[keyof T];
    }
    return resultado;
  };
  return { agendar: mesclar(TEXTOS_PADRAO_AGENDAR, agendar?.tipo === 'agendar' ? agendar.textos : undefined), meus: mesclar(TEXTOS_PADRAO_MEUS, meus?.tipo === 'meus' ? meus.textos : undefined) };
}

/**
 * Menu guiado, sem IA (spec 7.2): "1) Agendar, 2) Meus agendamentos". Usa as MESMAS regras do link público
 * (disponibilidade, antecedência, prazo, limite por WhatsApp), porque chama a mesma agenda. O estado de cada
 * conversa fica no banco e expira por inatividade.
 */
@Injectable()
export class BotService {
  private readonly logger = new Logger(BotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly agenda: AgendaService,
    private readonly whatsapp: WhatsappService,
    private readonly fluxoBot: FluxoBotService,
  ) {}

  /** Uma mensagem recebida de `telefone` (forma canônica). Roda no contexto do salão. */
  async receber(telefone: string, textoBruto: string, agora = new Date()): Promise<void> {
    const texto = sem(textoBruto);
    const { estado, dados } = await this.estadoDaConversa(telefone, agora);

    let resposta: Resposta;
    try {
      const fluxo = await this.fluxoBot.publicadoParaBot();
      resposta = await this.decidir(telefone, texto, textoBruto, estado, dados, agora, fluxo);
    } catch (e) {
      this.logger.error(`Bot falhou para ${telefone}: ${(e as Error).message}`);
      resposta = { texto: 'Tive um problema aqui. Tente de novo em instantes ou fale direto com o salão.', estado: 'MENU', dados: {} };
    }
    const pedido = resposta.pedidoAtendente ? { atendenteSolicitadoEm: agora } : {};
    await this.prisma.db.conversaBot.upsert({
      where: { estabelecimentoId_telefone: { estabelecimentoId: this.tenant.atual()!, telefone } },
      create: comTenant({ telefone, estado: resposta.estado, dados: resposta.dados as object, atualizadaEm: agora, ...pedido }),
      update: { estado: resposta.estado, dados: resposta.dados as object, atualizadaEm: agora, ...pedido },
    });
    if (resposta.texto) await this.whatsapp.responder(telefone, resposta.texto);
  }

  /** Durante atendimento humano, só `1` ou `2` podem confirmar ou cancelar um lembrete pendente. */
  async deveReceberDuranteAtendimentoHumano(telefone: string, textoBruto: string, agora = new Date()): Promise<boolean> {
    const { estado } = await this.estadoDaConversa(telefone, agora);
    const texto = sem(textoBruto);
    return (texto === '1' || texto === '2') && !!(await this.lembreteParaResposta(telefone, texto, estado, agora));
  }

  private async decidir(telefone: string, texto: string, bruto: string, estado: Estado, dados: Dados, agora: Date, fluxo: Fluxo): Promise<Resposta> {
    const salao = await this.agenda.salao();
    const textos = textosDoFluxo(fluxo);
    const buscar = (id: string): NoFluxo | undefined => fluxo.nos.find((n) => n.id === id);
    const menu = (id = fluxo.inicio, prefixo = ''): Resposta => {
      const no = buscar(id);
      if (!no || no.tipo !== 'menu') throw new Error('Menu do fluxo não encontrado.');
      return { texto: `${prefixo}${interpolar(no.texto, { salao: salao.nome })}\n\n${no.opcoes.map((o, i) => `${i + 1}) ${o.rotulo}`).join('\n')}`, estado: 'MENU', dados: { no: no.id } };
    };
    const menuPadrao = (): Resposta => {
      const padrao = FLUXO_PADRAO.nos.find((n): n is NoMenu => n.id === FLUXO_PADRAO.inicio && n.tipo === 'menu')!;
      return { texto: `${interpolar(padrao.texto, { salao: salao.nome })}\n\n${padrao.opcoes.map((o, i) => `${i + 1}) ${o.rotulo}`).join('\n')}`, estado: 'MENU', dados: {} };
    };

    if (['menu', 'inicio', 'comecar', 'recomecar'].includes(texto)) return menu();

    // Resposta ao lembrete ("1" confirma, "2" cancela) vale antes do menu, mas nunca no meio de um agendamento.
    const lembrado = await this.lembreteParaResposta(telefone, texto, estado, agora);
    if (lembrado) return this.responderLembrete(lembrado.id, SIM.has(texto), salao);

    const noSalvo = dados.no ? buscar(dados.no) : undefined;
    if (dados.no && (!noSalvo || (estado === 'MENU' && noSalvo.tipo !== 'menu') || (estado !== 'MENU' && noSalvo.tipo !== 'agendar' && noSalvo.tipo !== 'meus'))) {
      this.logger.error('Nó salvo da conversa não existe no fluxo; usando o padrão.');
      return menuPadrao();
    }
    if (estado === 'MENU') {
      const atual = noSalvo?.tipo === 'menu' ? noSalvo : buscar(fluxo.inicio) as NoMenu;
      if ((texto === '0' || texto === 'voltar') && atual.id !== fluxo.inicio) return menu();
      const escolha = /^[1-9]$/.test(texto) ? atual.opcoes[Number(texto) - 1] : undefined;
      if (!escolha) return menu(atual.id, 'Não entendi. ');
      let id: string | null = escolha.destino;
      const partes: string[] = [];
      for (let i = 0; i < fluxo.nos.length && id; i++) {
        const no = buscar(id);
        if (!no) break;
        if (no.tipo === 'mensagem') { partes.push(interpolar(no.texto, { salao: salao.nome })); id = no.destino; if (!id) id = fluxo.inicio; continue; }
        if (no.tipo === 'atendente') {
          // Termina aqui: o texto sai, o bot fica calado para este cliente (o webhook lê atendenteSolicitadoEm).
          partes.push(interpolar(no.texto, { salao: salao.nome }));
          return { texto: partes.filter(Boolean).join('\n\n'), estado: 'MENU', dados: {}, pedidoAtendente: true };
        }
        let resposta: Resposta;
        if (no.tipo === 'menu') resposta = menu(no.id);
        else if (no.tipo === 'agendar') resposta = await this.comecarAgendamento(salao, agora, textos);
        else resposta = await this.listarMeus(telefone, agora, textos);
        if (no.tipo === 'agendar' || no.tipo === 'meus') {
          if (resposta.estado !== 'MENU') resposta.dados = { ...resposta.dados, no: no.id, origem: atual.id };
        }
        return { ...resposta, texto: [...partes, resposta.texto].filter(Boolean).join('\n\n') };
      }
      this.logger.error('Caminho do fluxo inválido; usando o padrão.');
      return menuPadrao();
    }
    if (texto === '0' || texto === 'voltar') {
      const origem = dados.origem && buscar(dados.origem)?.tipo === 'menu' ? dados.origem : fluxo.inicio;
      return menu(origem);
    }
    const resposta = await this.passo(telefone, texto, bruto, estado, dados, salao, agora, textos);
    if (resposta.estado !== 'MENU') resposta.dados = { ...resposta.dados, no: dados.no, origem: dados.origem };
    return resposta;
  }

  // ---------------------------------------------------------------- responder o lembrete

  private async estadoDaConversa(telefone: string, agora: Date): Promise<{ estado: Estado; dados: Dados }> {
    const conversa = await this.prisma.db.conversaBot.findFirst({ where: { telefone } });
    const viva = conversa && agora.getTime() - conversa.atualizadaEm.getTime() < EXPIRA_CONVERSA_MS;
    return {
      estado: (viva ? (conversa.estado as Estado) : 'MENU') as Estado,
      dados: (viva ? (conversa.dados as Dados) : {}) as Dados,
    };
  }

  private async lembreteParaResposta(telefone: string, texto: string, estado: Estado, agora: Date) {
    if (estado !== 'MENU' || (!SIM.has(texto) && !NAO.has(texto))) return null;
    return this.agendamentoComLembrete(telefone, agora);
  }

  private agendamentoComLembrete(telefone: string, agora: Date) {
    return this.prisma.db.agendamento.findFirst({
      where: { cliente: { whatsapp: telefone }, status: 'AGENDADO', confirmacao: 'PENDENTE', lembreteEnviadoEm: { not: null }, inicio: { gt: agora } },
      orderBy: { lembreteEnviadoEm: 'desc' },
      select: { id: true },
    });
  }

  private async responderLembrete(id: string, confirma: boolean, salao: Salao): Promise<Resposta> {
    try {
      if (confirma) {
        const a = await this.agenda.confirmarPresenca(id);
        return { texto: `Confirmado! Esperamos você ${quandoPorExtenso(a.inicio, salao.fusoHorario)}. Para outras opções, digite menu.`, estado: 'MENU', dados: {} };
      }
      await this.agenda.cancelarPeloCliente(id);
      return { texto: 'Pronto, cancelei o seu horário. Quando quiser marcar de novo, digite menu.', estado: 'MENU', dados: {} };
    } catch (e) {
      return { texto: this.mensagemDe(e), estado: 'MENU', dados: {} };
    }
  }

  // ---------------------------------------------------------------- agendar

  private async comecarAgendamento(salao: Salao, agora: Date, t: Textos): Promise<Resposta> {
    try {
      await this.agenda.exigirAgendaAberta('BOT');
    } catch (e) {
      return { texto: this.mensagemDe(e), estado: 'MENU', dados: {} };
    }
    const catalogo = await this.agenda.catalogo();
    if (!catalogo.length) return { texto: interpolar(t.agendar.semHorarios, { salao: salao.nome }), estado: 'MENU', dados: {} };
    if (catalogo.length === 1) return this.perguntarServico(catalogo[0].id, salao, agora, t);
    return {
      texto: `${interpolar(t.agendar.perguntaProfissional, { salao: salao.nome })}\n\n${catalogo.map((p, i) => `${i + 1}) ${p.nome}`).join('\n')}\n\n0) Voltar`,
      estado: 'PROF', dados: { opcoes: catalogo.map((p) => p.id) },
    };
  }

  private async perguntarServico(profissionalId: string, salao: Salao, _agora: Date, t: Textos): Promise<Resposta> {
    const prof = (await this.agenda.catalogo()).find((p) => p.id === profissionalId);
    if (!prof) return { texto: 'Esse profissional não está mais disponível. Digite menu para recomeçar.', estado: 'MENU', dados: {} };
    const servicos = [...prof.servicos].sort((a, b) => a.servico.nome.localeCompare(b.servico.nome, 'pt-BR'));
    return {
      texto: `${interpolar(t.agendar.perguntaServico, { salao: salao.nome, profissional: prof.nome })}\n\n${servicos.map((s, i) => `${i + 1}) ${s.servico.nome} (${s.servico.duracaoMin} min, ${reais(s.precoCentavos)})`).join('\n')}\n\n0) Voltar`,
      estado: 'SERV', dados: { profissionalId, opcoes: servicos.map((s) => s.servicoId) },
    };
  }

  private async perguntarDia(profissionalId: string, duracaoMin: number, salao: Salao, estado: 'DIA' | 'REM_DIA', base: Dados, t: Textos): Promise<Resposta> {
    const dias = (await this.agenda.diasDisponiveis(salao, {
      profissionalId, duracaoMin, regime: 'PUBLICO', ignorarAgendamentoId: estado === 'REM_DIA' ? base.agendamentoId : undefined,
    })).filter((d) => d.livre).slice(0, MAX_DIAS);
    if (!dias.length) return { texto: interpolar(t.agendar.semDias, { salao: salao.nome }), estado: 'MENU', dados: {} };
    const hoje = hojeNoFuso(salao.fusoHorario);
    const rotulo = (d: string) => (d === hoje ? 'hoje' : DateTime.fromISO(d).setLocale('pt-BR').toFormat('ccc dd/MM'));
    return {
      texto: `${interpolar(t.agendar.perguntaDia, { salao: salao.nome })}\n\n${dias.map((d, i) => `${i + 1}) ${rotulo(d.data)}`).join('\n')}\n\n0) Voltar`,
      estado, dados: { ...base, opcoes: dias.map((d) => d.data) },
    };
  }

  private async perguntarHorario(salao: Salao, data: string, estado: 'HORA' | 'REM_HORA', base: Dados, t: Textos): Promise<Resposta> {
    const horarios = (await this.agenda.horarios(salao, {
      profissionalId: base.profissionalId!, duracaoMin: base.duracaoMin!, regime: 'PUBLICO',
      ignorarAgendamentoId: estado === 'REM_HORA' ? base.agendamentoId : undefined,
    }, data)).slice(0, MAX_HORARIOS);
    if (!horarios.length) return { texto: interpolar(t.agendar.diaLotado, { salao: salao.nome }), estado: 'MENU', dados: {} };
    return {
      texto: `${interpolar(t.agendar.perguntaHorario, { salao: salao.nome })}\n\n${horarios.map((h, i) => `${i + 1}) ${h.hora}`).join('\n')}\n\n0) Voltar`,
      estado, dados: { ...base, data, opcoes: horarios.map((h) => h.inicio) },
    };
  }

  private escolha(texto: string, dados: Dados): string | null {
    const n = Number(texto);
    return Number.isInteger(n) && n >= 1 ? (dados.opcoes?.[n - 1] ?? null) : null;
  }

  private async passo(telefone: string, texto: string, bruto: string, estado: Estado, dados: Dados, salao: Salao, agora: Date, t: Textos): Promise<Resposta> {
    const repetir = (prefixo = `${interpolar(t.agendar.naoEntendi, { salao: salao.nome })} `): Promise<Resposta> => this.reapresentar(telefone, estado, dados, salao, agora, prefixo, t);
    switch (estado) {
      case 'PROF': {
        const id = this.escolha(texto, dados);
        return id ? this.perguntarServico(id, salao, agora, t) : repetir();
      }
      case 'SERV': {
        const servicoId = this.escolha(texto, dados);
        if (!servicoId) return repetir();
        const prof = (await this.agenda.catalogo()).find((p) => p.id === dados.profissionalId);
        const duracaoMin = prof?.servicos.find((s) => s.servicoId === servicoId)?.servico.duracaoMin;
        if (!prof || !duracaoMin) return repetir('Esse serviço mudou. ');
        return this.perguntarDia(prof.id, duracaoMin, salao, 'DIA', { profissionalId: prof.id, servicoId, duracaoMin }, t);
      }
      case 'DIA': {
        const data = this.escolha(texto, dados);
        return data ? this.perguntarHorario(salao, data, 'HORA', { ...dados, opcoes: undefined }, t) : repetir();
      }
      case 'HORA': {
        const inicio = this.escolha(texto, dados);
        if (!inicio) return repetir();
        const cliente = await this.prisma.db.cliente.findFirst({ where: { whatsapp: telefone } });
        const proximo: Dados = { ...dados, inicio, opcoes: undefined, nome: cliente?.nome };
        return cliente ? this.resumo(proximo, salao, t) : { texto: interpolar(t.agendar.perguntaNome, { salao: salao.nome }), estado: 'NOME', dados: proximo };
      }
      case 'NOME': {
        if (bruto.trim().length < 2) return { texto: interpolar(t.agendar.nomeInvalido, { salao: salao.nome }), estado: 'NOME', dados };
        return this.resumo({ ...dados, nome: this.nomeBonito(bruto) }, salao, t);
      }
      case 'CONFIRMAR': {
        if (NAO.has(texto)) return { texto: interpolar(t.agendar.cancelouTudo, { salao: salao.nome, nome: dados.nome }), estado: 'MENU', dados: {} };
        if (!SIM.has(texto)) return repetir();
        try {
          await this.agenda.reservar({
            profissionalId: dados.profissionalId!, servicoId: dados.servicoId!, inicio: new Date(dados.inicio!),
            nome: dados.nome!, whatsapp: telefone, origem: OrigemAgendamento.BOT,
          });
          // A confirmação (com o link) sai pela fila logo em seguida: é a resposta a esta conversa.
          return { texto: interpolar(t.agendar.agendado, { salao: salao.nome, nome: dados.nome }), estado: 'MENU', dados: {} };
        } catch (e) {
          const msg = this.mensagemDe(e);
          if (e instanceof HttpException && e.getStatus() === 409) {
            const voltar = await this.perguntarHorario(salao, dados.data!, 'HORA', { ...dados, opcoes: undefined }, t);
            return { ...voltar, texto: `${msg}\n\n${voltar.texto}` };
          }
          return { texto: `${msg} Digite menu para recomeçar.`, estado: 'MENU', dados: {} };
        }
      }
      case 'MEUS': {
        const id = this.escolha(texto, dados);
        if (!id) return repetir();
        return { texto: interpolar(t.meus.menuAcao, { salao: salao.nome }), estado: 'ACAO', dados: { agendamentoId: id } };
      }
      case 'ACAO': {
        if (texto === '3') return { texto: 'Digite menu para ver as opções.', estado: 'MENU', dados: {} };
        if (texto === '2') {
          try {
            await this.agenda.cancelarPeloCliente(dados.agendamentoId!);
            return { texto: interpolar(t.meus.cancelado, { salao: salao.nome }), estado: 'MENU', dados: {} };
          } catch (e) {
            return { texto: `${this.mensagemDe(e)} Digite menu para outras opções.`, estado: 'MENU', dados: {} };
          }
        }
        if (texto === '1') {
          const a = await this.agenda.obterAgendamento(dados.agendamentoId!);
          try {
            this.agenda.exigirPodeAlterar(a, salao, agora);
          } catch (e) {
            return { texto: `${this.mensagemDe(e)} Digite menu para outras opções.`, estado: 'MENU', dados: {} };
          }
          return this.perguntarDia(a.profissionalId, a.duracaoMin, salao, 'REM_DIA', { agendamentoId: a.id, profissionalId: a.profissionalId, duracaoMin: a.duracaoMin }, t);
        }
        return repetir();
      }
      case 'REM_DIA': {
        const data = this.escolha(texto, dados);
        return data ? this.perguntarHorario(salao, data, 'REM_HORA', { ...dados, opcoes: undefined }, t) : repetir();
      }
      case 'REM_HORA': {
        const inicio = this.escolha(texto, dados);
        if (!inicio) return repetir();
        return {
          texto: interpolar(t.meus.remarcarConfirma, { salao: salao.nome, quando: quandoPorExtenso(new Date(inicio), salao.fusoHorario) }),
          estado: 'REM_CONFIRMAR', dados: { ...dados, inicio, opcoes: undefined },
        };
      }
      case 'REM_CONFIRMAR': {
        if (NAO.has(texto)) return { texto: interpolar(t.meus.remarcarMantido, { salao: salao.nome }), estado: 'MENU', dados: {} };
        if (!SIM.has(texto)) return repetir();
        try {
          await this.agenda.remarcarPeloCliente(dados.agendamentoId!, new Date(dados.inicio!));
          return { texto: '', estado: 'MENU', dados: {} }; // a confirmação do novo horário sai pela fila
        } catch (e) {
          return { texto: `${this.mensagemDe(e)} Digite menu para recomeçar.`, estado: 'MENU', dados: {} };
        }
      }
      default:
        return repetir();
    }
  }

  private async resumo(d: Dados, salao: Salao, t: Textos): Promise<Resposta> {
    const prof = (await this.agenda.catalogo()).find((p) => p.id === d.profissionalId);
    const sv = prof?.servicos.find((s) => s.servicoId === d.servicoId);
    return {
      texto: [
        interpolar(t.agendar.resumoTitulo, { salao: salao.nome, nome: d.nome, profissional: prof?.nome, servico: sv?.servico.nome, preco: reais(sv?.precoCentavos ?? 0), quando: quandoPorExtenso(new Date(d.inicio!), salao.fusoHorario) }),
        `${sv?.servico.nome} com ${prof?.nome} (${reais(sv?.precoCentavos ?? 0)})`,
        quandoPorExtenso(new Date(d.inicio!), salao.fusoHorario),
        `Para ${d.nome}`,
        '',
        interpolar(t.agendar.avisoLgpd, { salao: salao.nome, nome: d.nome, profissional: prof?.nome, servico: sv?.servico.nome, preco: reais(sv?.precoCentavos ?? 0), quando: quandoPorExtenso(new Date(d.inicio!), salao.fusoHorario) }),
        '',
        '1) Confirmar',
        '2) Cancelar',
      ].join('\n'),
      estado: 'CONFIRMAR', dados: { ...d, opcoes: undefined },
    };
  }

  private nomeBonito(nome: string): string {
    const particulas = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
    return nome.trim().split(/\s+/)
      .map((p, i) => (i > 0 && particulas.has(p.toLowerCase()) ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()))
      .join(' ').slice(0, 80);
  }

  /** Apresenta de novo o passo atual quando a resposta não bateu com nenhuma opção. */
  private async reapresentar(telefone: string, estado: Estado, dados: Dados, salao: Salao, agora: Date, prefixo: string, t: Textos): Promise<Resposta> {
    let r: Resposta;
    switch (estado) {
      case 'PROF': r = await this.comecarAgendamento(salao, agora, t); break;
      case 'SERV': r = await this.perguntarServico(dados.profissionalId!, salao, agora, t); break;
      case 'DIA': r = await this.perguntarDia(dados.profissionalId!, dados.duracaoMin!, salao, 'DIA', { profissionalId: dados.profissionalId, servicoId: dados.servicoId, duracaoMin: dados.duracaoMin }, t); break;
      case 'HORA': r = await this.perguntarHorario(salao, dados.data!, 'HORA', { ...dados, opcoes: undefined }, t); break;
      case 'MEUS': r = await this.listarMeus(telefone, agora, t); break;
      case 'ACAO': return { texto: `${prefixo}${interpolar(t.meus.menuAcao, { salao: salao.nome })}`, estado, dados };
      case 'CONFIRMAR': case 'REM_CONFIRMAR': return { texto: `${prefixo}Responda 1 para confirmar ou 2 para cancelar.`, estado, dados };
      case 'REM_DIA': r = await this.perguntarDia(dados.profissionalId!, dados.duracaoMin!, salao, 'REM_DIA', { agendamentoId: dados.agendamentoId, profissionalId: dados.profissionalId, duracaoMin: dados.duracaoMin }, t); break;
      case 'REM_HORA': r = await this.perguntarHorario(salao, dados.data!, 'REM_HORA', { ...dados, opcoes: undefined }, t); break;
      default: return { texto: 'Digite menu para ver as opções.', estado: 'MENU', dados: {} };
    }
    return { ...r, texto: `${prefixo}${r.texto}` };
  }

  // ---------------------------------------------------------------- meus agendamentos

  private async listarMeus(telefone: string, agora: Date, t: Textos): Promise<Resposta> {
    const lista = await this.prisma.db.agendamento.findMany({
      where: { cliente: { whatsapp: telefone }, status: 'AGENDADO', inicio: { gt: agora } },
      orderBy: { inicio: 'asc' }, take: MAX_MEUS,
      include: { servico: { select: { nome: true } }, profissional: { select: { nome: true } } },
    });
    const { fusoHorario, nome } = await this.agenda.salao();
    if (!lista.length) return { texto: interpolar(t.meus.semAgendamentos, { salao: nome }), estado: 'MENU', dados: {} };
    return {
      texto: `${interpolar(t.meus.listaTitulo, { salao: nome })}\n\n${lista.map((a, i) => `${i + 1}) ${quandoPorExtenso(a.inicio, fusoHorario)}, ${a.servico.nome} com ${a.profissional.nome}`).join('\n')}\n\n${interpolar(t.meus.listaRodape, { salao: nome })}`,
      estado: 'MEUS', dados: { opcoes: lista.map((a) => a.id) },
    };
  }

  private mensagemDe(e: unknown): string {
    if (e instanceof ForbiddenException || e instanceof HttpException) {
      const r = e.getResponse();
      const msg = typeof r === 'string' ? r : (r as { message?: string | string[] }).message;
      return Array.isArray(msg) ? msg[0] : (msg ?? 'Não foi possível.');
    }
    return 'Não foi possível agora. Tente de novo em instantes.';
  }
}

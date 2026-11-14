import { Routes } from '@angular/router';
import { cadastroConcluido, cadastroPendente, exigirLogin, inicioPorPapel, painelLegado, slugDoSalao, soDono, soVisitante } from './core/guards';
// Tipo só para a guarda de saída: não puxa a página para o bundle principal.
import type { BotPage } from './features/bot/bot.page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'painel' },
  {
    path: 'entrar',
    canActivate: [soVisitante],
    title: 'Entrar | Hora H',
    loadComponent: () => import('./features/auth/entrar.page').then((m) => m.EntrarPage),
  },
  {
    path: 'cadastrar',
    canActivate: [soVisitante],
    title: 'Criar conta | Hora H',
    loadComponent: () => import('./features/auth/cadastrar.page').then((m) => m.CadastrarPage),
  },
  {
    path: 'convite/:token',
    title: 'Convite | Hora H',
    loadComponent: () => import('./features/auth/convite.page').then((m) => m.ConvitePage),
  },
  // Links antigos /painel/... (e-mails, app instalado, favoritos): o guard leva para /<slug>/painel/... com o slug do salão.
  {
    path: 'painel',
    canActivate: [exigirLogin, painelLegado],
        // Com o guard devolvendo UrlTree a rota nunca renderiza; só renderiza se o salão não carregar.
    children: [
      {
        path: '**',
        title: 'Painel | Hora H',
        loadComponent: () => import('./features/shell/painel-indisponivel.page').then((m) => m.PainelIndisponivelPage),
      },
    ],
  },
  {
    path: ':slug/painel',
    canActivate: [exigirLogin, slugDoSalao],
    loadComponent: () => import('./features/shell/shell.component').then((m) => m.ShellComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        canActivate: [inicioPorPapel, cadastroConcluido],
        title: 'Início | Hora H',
        loadComponent: () => import('./features/inicio/inicio.page').then((m) => m.InicioPage),
      },
      {
        path: 'cadastro',
        canActivate: [soDono, cadastroPendente],
        title: 'Cadastro do salão | Hora H',
        loadComponent: () => import('./features/onboarding/cadastro.page').then((m) => m.CadastroPage),
      },
      {
        path: 'cadastro/:etapa',
        canActivate: [soDono, cadastroPendente],
        title: 'Cadastro do salão | Hora H',
        loadComponent: () => import('./features/onboarding/cadastro.page').then((m) => m.CadastroPage),
      },
      {
        path: 'agenda',
        canActivate: [cadastroConcluido],
        title: 'Agenda | Hora H',
        loadComponent: () => import('./features/agenda/agenda.page').then((m) => m.AgendaPage),
      },
      {
        path: 'agenda/novo',
        canActivate: [cadastroConcluido],
        title: 'Novo agendamento | Hora H',
        loadComponent: () => import('./features/agenda/agendamento-novo.page').then((m) => m.AgendamentoNovoPage),
      },
      {
        path: 'agenda/bloquear',
        canActivate: [cadastroConcluido],
        title: 'Bloquear horário | Hora H',
        loadComponent: () => import('./features/agenda/bloqueio.page').then((m) => m.BloqueioPage),
      },
      {
        path: 'agenda/:id',
        canActivate: [cadastroConcluido],
        title: 'Agendamento | Hora H',
        loadComponent: () => import('./features/agenda/agendamento.page').then((m) => m.AgendamentoPage),
      },
      {
        path: 'profissionais',
        canActivate: [soDono, cadastroConcluido],
        title: 'Profissionais | Hora H',
        loadComponent: () => import('./features/profissionais/profissionais.page').then((m) => m.ProfissionaisPage),
      },
      {
        path: 'profissionais/:id',
        canActivate: [soDono, cadastroConcluido],
        title: 'Profissional | Hora H',
        loadComponent: () => import('./features/profissionais/profissional.page').then((m) => m.ProfissionalPage),
      },
      {
        path: 'servicos',
        canActivate: [soDono, cadastroConcluido],
        title: 'Serviços | Hora H',
        loadComponent: () => import('./features/servicos/servicos.page').then((m) => m.ServicosPage),
      },
      {
        path: 'configuracoes',
        canActivate: [soDono, cadastroConcluido],
        title: 'Ajustes | Hora H',
        loadComponent: () => import('./features/configuracoes/configuracoes.page').then((m) => m.ConfiguracoesPage),
      },
      {
        path: 'assinatura',
        canActivate: [soDono, cadastroConcluido],
        title: 'Assinatura | Hora H',
        loadComponent: () => import('./features/assinatura/assinatura.page').then((m) => m.AssinaturaPage),
      },
      {
        path: 'whatsapp',
        canActivate: [soDono, cadastroConcluido],
        title: 'WhatsApp | Hora H',
        loadComponent: () => import('./features/whatsapp/whatsapp.page').then((m) => m.WhatsappPage),
      },
      {
        path: 'conversas',
        canActivate: [soDono, cadastroConcluido],
        title: 'Conversas | Hora H',
        loadComponent: () => import('./features/conversas/conversas.page').then((m) => m.ConversasPage),
      },
      {
        path: 'conversas/:telefone',
        canActivate: [soDono, cadastroConcluido],
        title: 'Conversa | Hora H',
        loadComponent: () => import('./features/conversas/conversa.page').then((m) => m.ConversaPage),
      },
      {
        path: 'bot',
        canActivate: [soDono, cadastroConcluido],
        // Sai da tela com o rascunho salvo; se não der, segura a saída e oferece "sair sem salvar".
        canDeactivate: [(pagina: BotPage, _rota, _estado, proxima) => pagina.podeSair(proxima?.url)],
        title: 'Assistente virtual | Hora H',
        loadComponent: () => import('./features/bot/bot.page').then((m) => m.BotPage),
      },
      {
        path: 'notificacoes',
        canActivate: [soDono, cadastroConcluido],
        title: 'Notificações | Hora H',
        loadComponent: () => import('./features/notificacoes/notificacoes.page').then((m) => m.NotificacoesPage),
      },
      {
        path: 'meu-perfil',
        title: 'Meu perfil | Hora H',
        loadComponent: () => import('./features/profissionais/meu-perfil.page').then((m) => m.MeuPerfilPage),
      },
    ],
  },
  {
    path: 'agendamento/:token',
    title: 'Seu horário | Hora H',
    loadComponent: () => import('./features/publico/meu-agendamento.page').then((m) => m.MeuAgendamentoPage),
  },
  // Página pública do salão. Fica depois de todas as rotas fixas: `entrar`, `painel` etc. são slugs reservados.
  {
    path: ':slug',
    title: 'Agendar | Hora H',
    loadComponent: () => import('./features/publico/publico.page').then((m) => m.PublicoPage),
  },
  { path: '**', redirectTo: 'painel' },
];

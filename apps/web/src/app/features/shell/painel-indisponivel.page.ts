import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Link antigo `/painel/...` quando o salão não carregou (API fora do ar): sem o slug não dá para montar o
 * endereço novo. Em vez de tela em branco, avisa e deixa tentar de novo. Fica sob `/painel`, nunca em
 * `/entrar`, para não esbarrar em `soVisitante` (que manda quem está logado de volta para `/painel`).
 */
@Component({
  selector: 'app-painel-indisponivel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <div class="empty">
        <h2>Não deu para abrir o painel</h2>
        <p>Sem resposta do servidor. Confira a internet e tente de novo.</p>
        <button type="button" class="btn" (click)="tentarDeNovo()">Tentar de novo</button>
      </div>
    </main>
  `,
})
export class PainelIndisponivelPage {
  protected tentarDeNovo(): void {
    location.reload();
  }
}

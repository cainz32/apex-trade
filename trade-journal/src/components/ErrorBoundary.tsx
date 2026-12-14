import { Component, type ReactNode } from 'react';
import { getData } from '../lib/store';

/** Se alguma tela der erro, o programa não fica em branco: mostra o aviso e deixa salvar os dados. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  render() {
    if (!this.state.error) return this.props.children;
    const backup = () => { const t = JSON.stringify(getData()); const name = `trade-journal-${new Date().toISOString().slice(0, 10)}.json`; if (window.tj) void window.tj.saveFile(name, t); };
    return (
      <div className="crash">
        <h2>Algo deu errado nesta tela</h2>
        <p>Seus dados estão salvos. Clique em <b>Voltar</b> para continuar. Se repetir, exporte um backup e me mande o print.</p>
        <code>{this.state.error}</code>
        <div className="row-btns"><button className="primary" onClick={() => this.setState({ error: null })}>Voltar</button><button className="ghost" onClick={backup}>Exportar backup</button></div>
      </div>
    );
  }
}

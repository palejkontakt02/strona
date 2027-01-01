import { Component, type ReactNode } from 'react';
import { reloadApp } from '../lib/showcaseBoot';

/** Zamiast białego ekranu: komunikat i przeładowanie (dane są w chmurze / w przeglądarce, nic nie ginie). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="center-screen">
        <div className="card auth-card">
          <h1>Coś poszło nie tak</h1>
          <p className="muted">Ten ekran się nie wyświetlił. Twoje dane i zapisane treningi są bezpieczne. Stuknij „Odśwież”. Jeśli to wraca, napisz do trenera, co było na ekranie.</p>
          <details className="muted small">
            <summary>Szczegóły techniczne</summary>
            {this.state.error.message}
          </details>
          <button className="btn btn-primary btn-block" onClick={reloadApp}>
            Odśwież
          </button>
        </div>
      </div>
    );
  }
}

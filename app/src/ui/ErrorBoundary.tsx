import { Component, type ReactNode } from 'react'
import { reportError } from '../lib/monitor'

/** Si una pantalla falla al dibujarse, muestra un aviso en vez de la página en blanco y registra el error. */
export default class ErrorBoundary extends Component<{ children: ReactNode; where?: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: unknown) { reportError(error, this.props.where) }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="panel crash" role="alert" id="crash">
      <h3>Algo falló en esta pantalla</h3>
      <p>El error quedó registrado para el equipo de soporte. Tus ventas ya registradas no se perdieron.</p>
      <button className="btn" onClick={() => location.reload()}>Volver a cargar</button>
    </div>
  }
}

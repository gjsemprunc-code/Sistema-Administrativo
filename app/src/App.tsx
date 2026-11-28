import { useState } from 'react'
import { SessionProvider, useSession } from './lib/session'
import { ToastProvider, useToast } from './ui/kit'
import Login from './pages/Login'
import ChangePassword from './pages/ChangePassword'
import Shell, { type View } from './pages/Shell'
import { SuperPanel, SuperComercios, SuperUsuarios, SuperActividad } from './pages/super/Super'
import { AdminInicio, RateModal, Pendiente } from './pages/admin/Admin'
import Vender from './pages/pos/Vender'
import Ventas from './pages/pos/Ventas'
import Caja from './pages/pos/Caja'
import Inventario from './pages/admin/Inventario'
import Compras from './pages/admin/Compras'
import Clientes from './pages/admin/Clientes'

function Routes() {
  const { me, loading } = useSession(); const [rate, setRate] = useState(false)
  if (loading) return <p className="empty" style={{ padding: 24 }}>Cargando…</p>
  if (!me) return <Login />
  if (me.must_change_password) return <ChangePassword forced />
  const P = (w: string) => () => <Pendiente what={w} />
  const views: View[] = [
    { id: 'sa-panel', label: 'Panel', roles: ['super'], render: () => <SuperPanel /> },
    { id: 'sa-comercios', label: 'Comercios', roles: ['super'], render: () => <SuperComercios /> },
    { id: 'sa-usuarios', label: 'Usuarios', roles: ['super'], render: () => <SuperUsuarios /> },
    { id: 'sa-actividad', label: 'Actividad', roles: ['super'], render: () => <SuperActividad /> },
    { id: 'inicio', label: 'Inicio', roles: ['admin'], render: () => <AdminInicio onRate={() => setRate(true)} /> },
    { id: 'vender', label: 'Vender', roles: ['admin', 'empleado'], render: () => <Vender /> },
    { id: 'ventas', label: 'Ventas', roles: ['admin', 'empleado'], render: () => <Ventas /> },
    { id: 'caja', label: 'Caja y turnos', roles: ['admin', 'empleado'], render: () => <Caja /> },
    { id: 'inventario', label: 'Inventario', roles: ['admin', 'empleado'], render: () => <Inventario /> },
    { id: 'compras', label: 'Compras', roles: ['admin'], render: () => <Compras /> },
    { id: 'clientes', label: 'Clientes', roles: ['admin', 'empleado'], render: () => <Clientes /> },
    { id: 'reportes', label: 'Reportes', roles: ['admin'], render: P('Reportes') },
    { id: 'cuenta', label: 'Mi cuenta', roles: ['super', 'admin', 'empleado'], render: () => <ChangePassword /> },
  ]
  return <><Shell views={views} onRate={() => setRate(true)} />{rate && <RateModal onClose={() => setRate(false)} />}</>
}

function WithSession() { const toast = useToast(); return <SessionProvider onNotice={toast}><Routes /></SessionProvider> }
export default function App() { return <ToastProvider><WithSession /></ToastProvider> }

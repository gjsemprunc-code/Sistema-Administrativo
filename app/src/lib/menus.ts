// Secciones del menú que el super admin puede habilitar por comercio y rol. "Mi cuenta" siempre está.
export type Role = 'admin' | 'supervisor' | 'inventario' | 'compras' | 'empleado'
export const COMPANY_ROLES: Role[] = ['admin', 'supervisor', 'inventario', 'compras', 'empleado']
export type Menus = Partial<Record<Role, string[]>> | null
const N: Record<string, string> = { inicio: 'Inicio', vender: 'Vender', ventas: 'Ventas', caja: 'Caja y turnos', inventario: 'Inventario', compras: 'Compras', gastos: 'Gastos', clientes: 'Clientes', reportes: 'Reportes', usuarios: 'Usuarios', config: 'Configuración' }
/** Secciones que puede tener cada rol (igual que _role_menus en el servidor). */
export const ROLE_MENUS: Record<Role, string[]> = {
  admin: ['inicio', 'vender', 'ventas', 'caja', 'inventario', 'compras', 'gastos', 'clientes', 'reportes', 'usuarios', 'config'],
  supervisor: ['inicio', 'vender', 'ventas', 'caja', 'inventario', 'gastos', 'clientes', 'reportes'],
  inventario: ['inventario'],
  compras: ['inventario', 'compras'],
  empleado: ['vender', 'ventas', 'caja', 'inventario', 'clientes'],
}
export const MENU_OPTS = Object.fromEntries(COMPANY_ROLES.map((r) => [r, ROLE_MENUS[r].map((id) => [id, N[id]] as [string, string])])) as Record<Role, [string, string][]>
export const ALL_MENUS = ROLE_MENUS
/** Lo que cada rol puede hacer (el servidor aplica lo mismo). */
const CAN = {
  supervisa: ['admin', 'supervisor'],          // todas las ventas y turnos, devoluciones, verificar pagos, límites de crédito
  productos: ['admin', 'inventario', 'compras'], // crear y editar productos
  costos: ['admin', 'inventario', 'compras'],
  existencia: ['admin', 'inventario'],         // ajustes, traslados, importar existencia
  precios: ['admin'], todo: ['admin'],
} as const
export const can = (me: { role: string } | null | undefined, what: keyof typeof CAN) => !!me && (CAN[what] as readonly string[]).includes(me.role)
/** ¿Puede este rol ver esta sección en este comercio? */
export const allowed = (menus: Menus | undefined, role: string, id: string) => {
  if (id === 'cuenta' || role === 'super' || !menus) return true
  const l = menus[role as Role]; return !l || l.includes(id)
}
/** ¿El usuario actual ve esta sección? (menú del comercio y menú personal) */
export const canSee = (me: { role: string; menus?: string[] | null; company: { menus?: Menus } | null } | null, id: string) =>
  !!me && allowed(me.company?.menus, me.role, id) && (id === 'cuenta' || me.role === 'super' || !me.menus || me.menus.includes(id))

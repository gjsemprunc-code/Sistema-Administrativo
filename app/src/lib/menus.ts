// Secciones del menú que el super admin puede habilitar por comercio y rol. "Mi cuenta" siempre está.
export type Menus = { admin?: string[]; empleado?: string[] } | null
export const MENU_OPTS: Record<'admin' | 'empleado', [string, string][]> = {
  admin: [['inicio', 'Inicio'], ['vender', 'Vender'], ['ventas', 'Ventas'], ['caja', 'Caja y turnos'], ['inventario', 'Inventario'], ['compras', 'Compras'], ['gastos', 'Gastos'], ['clientes', 'Clientes'], ['reportes', 'Reportes'], ['usuarios', 'Usuarios'], ['config', 'Configuración']],
  empleado: [['vender', 'Vender'], ['ventas', 'Ventas'], ['caja', 'Caja y turnos'], ['inventario', 'Inventario'], ['clientes', 'Clientes']],
}
export const ALL_MENUS = { admin: MENU_OPTS.admin.map((x) => x[0]), empleado: MENU_OPTS.empleado.map((x) => x[0]) }
/** ¿Puede este rol ver esta sección en este comercio? */
export const allowed = (menus: Menus | undefined, role: string, id: string) => {
  if (id === 'cuenta' || role === 'super' || !menus) return true
  const l = menus[role as 'admin' | 'empleado']; return !l || l.includes(id)
}
/** ¿El usuario actual ve esta sección? (menú del comercio y menú personal) */
export const canSee = (me: { role: string; menus?: string[] | null; company: { menus?: Menus } | null } | null, id: string) =>
  !!me && allowed(me.company?.menus, me.role, id) && (id === 'cuenta' || me.role === 'super' || !me.menus || me.menus.includes(id))

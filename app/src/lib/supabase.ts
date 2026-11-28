import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_KEY as string
if (!url || !key) throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_KEY (ver .env.example)')

export const sb = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cajaclara-auth' },
})

/** Los usuarios de comercio entran con su nombre de usuario; el super admin con su correo. */
export const loginEmail = (user: string) => {
  const u = user.trim().toLowerCase()
  return u.includes('@') ? u : `${u}@usuarios.cajaclara.invalid`
}

/** Llama una función del servidor y convierte el error en un mensaje legible. */
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw new Error(cleanError(error.message))
  return data as T
}

export const cleanError = (m: string) =>
  m.replace(/^.*?ERROR:\s*/, '').replace(/\s*CONTEXT:.*$/s, '').trim() || 'Ocurrió un error. Intenta de nuevo.'

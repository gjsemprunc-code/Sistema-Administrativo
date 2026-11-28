// Logo de cada comercio: se achica en el equipo y se guarda en Supabase Storage (carpeta del comercio).
import { sb, rpc } from './supabase'

const BASE = import.meta.env.VITE_SUPABASE_URL as string
export const logoUrl = (path?: string | null) => (path ? `${BASE}/storage/v1/object/public/logos/${path}` : '')
export const productImgUrl = (path?: string | null) => (path ? `${BASE}/storage/v1/object/public/productos/${path}` : '')

const MAX_IN = 8 * 1024 * 1024, MAX_OUT = 1024 * 1024

export async function shrink(file: File, SIDE = 512): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Usa una imagen PNG, JPG o WebP')
  if (file.size > MAX_IN) throw new Error('La imagen es muy pesada (máximo 8 MB)')
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(file) } catch { throw new Error('No se pudo leer la imagen') }
  const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height))
  const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k))
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close()
  const out = (t: string) => new Promise<Blob | null>((r) => cv.toBlob(r, t, 0.9))
  let b = await out('image/webp'); if (!b || b.type !== 'image/webp') b = await out('image/png')
  if (!b) throw new Error('No se pudo procesar la imagen')
  if (b.size > MAX_OUT) throw new Error('La imagen quedó muy pesada; prueba con otra más simple')
  return b
}

/** Sube el logo y lo asigna al comercio. Devuelve la ruta nueva. */
export async function uploadLogo(companyId: string, file: File): Promise<string> {
  const blob = await shrink(file)
  const path = `${companyId}/logo-${Date.now()}.${blob.type === 'image/webp' ? 'webp' : 'png'}`
  const { error } = await sb.storage.from('logos').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
  if (error) throw new Error(/row-level|security|unauthorized/i.test(error.message) ? 'No tienes permiso para cambiar este logo' : error.message)
  const old = await rpc<string | null>('set_company_logo', { p_company: companyId, p_path: path })
  if (old && old !== path) await sb.storage.from('logos').remove([old]).catch(() => {})
  return path
}

export async function removeLogo(companyId: string) {
  const old = await rpc<string | null>('set_company_logo', { p_company: companyId, p_path: null })
  if (old) await sb.storage.from('logos').remove([old]).catch(() => {})
}

/** Sube la foto de un producto (se achica a 600 px) y la asigna. Devuelve la ruta nueva. */
export async function uploadProductImage(companyId: string, productId: string, file: File): Promise<string> {
  const blob = await shrink(file, 600)
  const path = `${companyId}/${productId}-${Date.now()}.${blob.type === 'image/webp' ? 'webp' : 'png'}`
  const { error } = await sb.storage.from('productos').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
  if (error) throw new Error(/row-level|security|unauthorized/i.test(error.message) ? 'No tienes permiso para cambiar fotos' : error.message)
  const old = await rpc<string | null>('set_product_image', { p_product: productId, p_path: path })
  if (old && old !== path) await sb.storage.from('productos').remove([old]).catch(() => {})
  return path
}
export async function removeProductImage(productId: string) {
  const old = await rpc<string | null>('set_product_image', { p_product: productId, p_path: null })
  if (old) await sb.storage.from('productos').remove([old]).catch(() => {})
}

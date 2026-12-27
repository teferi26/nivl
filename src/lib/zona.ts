// NIVL · La zona horaria del teléfono en `profiles.timezone` (0145).
//
// El servidor decide con ella qué día es «hoy»: topes de XP, rankings, ritual
// del coach, nutrición y agua. Nacía en Europe/Madrid y nadie la cambiaba.
//
// Solo se escribe con la RPC `set_timezone`, que valida el nombre y no deja
// cambiarla más de una vez cada 20 horas. Es accesorio: nunca lanza.

import { AppState } from 'react-native';
import { zonaDispositivo } from './dates';
import { supabase } from './supabase';

/** Lo último resuelto (guardado, igual o rechazado por inválido): no se repite. */
let resuelta: string | null = null;
let enVuelo: Promise<void> | null = null;
/** Servidor sin la 0145 (la OTA puede llegar antes): no se insiste en esta sesión. */
let sinRpc = false;

async function enviar(clave: string, zona: string): Promise<void> {
  try {
    const { data, error } = await supabase.rpc('set_timezone', { p_tz: zona });
    if (error) {
      // PGRST202: PostgREST no encuentra la función. 42883: Postgres tampoco.
      if (error.code === 'PGRST202' || error.code === '42883') sinRpc = true;
      return;
    }
    const r = data as { ok?: boolean; reason?: string | null } | null;
    // Con 'espera' (cambio reciente) se vuelve a intentar al reabrir la app.
    if (r?.ok || r?.reason === 'zona_invalida') resuelta = clave;
  } catch {
    // Sin red: en la próxima apertura.
  }
}

/** Guarda la zona del dispositivo si ha cambiado. Nunca lanza. */
export async function asegurarZona(userId: string): Promise<void> {
  if (enVuelo) await enVuelo;
  const zona = zonaDispositivo();
  if (sinRpc || !zona) return;
  const clave = `${userId}|${zona}`;
  if (resuelta === clave) return;
  const envio = enviar(clave, zona).finally(() => {
    if (enVuelo === envio) enVuelo = null;
  });
  enVuelo = envio;
  await envio;
}

/** Al entrar con sesión y cada vez que la app vuelve a primer plano. Devuelve cómo pararlo. */
export function sincronizarZona(userId: string): () => void {
  void asegurarZona(userId);
  const escucha = AppState.addEventListener('change', (estado) => {
    if (estado === 'active') void asegurarZona(userId);
  });
  return () => escucha.remove();
}

/** Solo para pruebas. */
export function __reiniciarZona(): void {
  resuelta = null;
  enVuelo = null;
  sinRpc = false;
}

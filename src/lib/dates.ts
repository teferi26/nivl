import { fechaLarga } from '@/i18n/formato';

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Valida una clave de fecha YYYY-MM-DD. Una clave corrupta producía un
// Invalid Date silencioso que rompía comparaciones y dejaba misiones sin programar.
export function isValidKey(key: string): boolean {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  return Number.isFinite(y) && m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

export function dateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * La clave del día en una zona horaria IANA (la del perfil: `profiles.timezone`),
 * la misma con la que el servidor y el coach deciden qué es «hoy». Sin zona o
 * con una zona inválida, la del dispositivo (dateKey).
 */
export function dateKeyEnZona(timezone: string | null | undefined, d: Date = new Date()): string {
  if (!timezone) return dateKey(d);
  try {
    const partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
    const key = `${v('year')}-${v('month')}-${v('day')}`;
    return isValidKey(key) ? key : dateKey(d);
  } catch {
    return dateKey(d);
  }
}

/** La zona IANA del dispositivo ('America/Lima'), o null si no la da (o da un desfase suelto). */
export function zonaDispositivo(): string | null {
  try {
    const zona: unknown = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zona === 'string' && /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(zona) ? zona : null;
  } catch {
    return null;
  }
}

function parseKey(key: string): Date {
  if (!isValidKey(key)) throw new Error(`Clave de fecha inválida: ${key}`);
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key: string, n: number): string {
  const date = parseKey(key);
  date.setDate(date.getDate() + n);
  return dateKey(date);
}

// 1 = lunes … 7 = domingo
export function isoWeekday(d: Date): number {
  return d.getDay() === 0 ? 7 : d.getDay();
}

export function weekdayOfKey(key: string): number {
  return isoWeekday(parseKey(key));
}

export function formatLongDate(d: Date = new Date()): string {
  // En español, idéntico a toLocaleDateString('es-ES'); con la interfaz en
  // otro idioma (Modos F1), Intl en ese idioma.
  const s = fechaLarga(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "Domingo, 16 de agosto" a partir de una clave. */
export function nombreDia(key: string): string {
  return formatLongDate(parseKey(key));
}

/** "sábado, 19 de septiembre de 2026": para fechas a años vista, donde el año importa. */
export function fechaConAnio(key: string): string {
  return fechaLarga(parseKey(key), true);
}

/**
 * Cómo de lejos queda ese día: "Hoy", "Ayer", "Hace 5 días", "Hace 3 semanas".
 *
 * Sin esto, una pantalla que enseña "2026-08-12" obliga a hacer la resta
 * mentalmente cada vez. Con periodos largos se pasa a semanas porque "hace 34
 * días" no lo procesa nadie.
 */
export function relativoDe(key: string, hoy: string = dateKey()): string {
  const dias = Math.round((parseKey(hoy).getTime() - parseKey(key).getTime()) / 86400000);
  if (dias === 0) return 'Hoy';
  if (dias === 1) return 'Ayer';
  if (dias === -1) return 'Mañana';
  if (dias < 0) return `Dentro de ${-dias} días`;
  if (dias < 14) return `Hace ${dias} días`;
  const semanas = Math.round(dias / 7);
  if (semanas < 9) return `Hace ${semanas} semanas`;
  return `Hace ${Math.round(dias / 30)} meses`;
}

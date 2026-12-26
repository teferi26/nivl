import { AppState } from 'react-native';
import { zonaDispositivo } from '../dates';
import { supabase } from '../supabase';
import { __reiniciarZona, asegurarZona, sincronizarZona } from '../zona';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn() } }));

const rpc = supabase.rpc as unknown as jest.Mock;
const fijar = (timeZone: unknown) =>
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation((() => ({ resolvedOptions: () => ({ timeZone }) })) as never);

beforeEach(() => {
  __reiniciarZona();
  rpc.mockReset();
  rpc.mockResolvedValue({ data: { ok: true, reason: null }, error: null });
});
afterEach(() => jest.restoreAllMocks());

describe('zonaDispositivo', () => {
  test.each(['America/Lima', 'America/Argentina/Buenos_Aires', 'America/Port-au-Prince', 'UTC'])('%s vale', (z) => {
    fijar(z);
    expect(zonaDispositivo()).toBe(z);
  });
  test.each([undefined, '', '+02:00', 'GMT+02:00', 7])('%s no es una zona', (z) => {
    fijar(z);
    expect(zonaDispositivo()).toBeNull();
  });
});

describe('asegurarZona', () => {
  test('la guarda una vez, y otra al cambiar de zona o de cuenta', async () => {
    fijar('America/Lima');
    await asegurarZona('u1');
    await asegurarZona('u1');
    expect(rpc.mock.calls).toEqual([['set_timezone', { p_tz: 'America/Lima' }]]);
    fijar('Asia/Tokyo');
    await asegurarZona('u1');
    await asegurarZona('u2');
    expect(rpc).toHaveBeenCalledTimes(3);
  });
  test('dos llamadas a la vez hacen una sola petición', async () => {
    fijar('America/Lima');
    await Promise.all([asegurarZona('u1'), asegurarZona('u1')]);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  test('con espera o sin red se reintenta; con zona inválida, no', async () => {
    fijar('America/Lima');
    rpc.mockResolvedValueOnce({ data: { ok: false, reason: 'espera' }, error: null });
    await asegurarZona('u1');
    rpc.mockRejectedValueOnce(new Error('red'));
    await asegurarZona('u1');
    rpc.mockResolvedValueOnce({ data: { ok: false, reason: 'zona_invalida' }, error: null });
    await asegurarZona('u1');
    await asegurarZona('u1');
    expect(rpc).toHaveBeenCalledTimes(3);
  });
  test('sin la 0145 en el servidor no insiste ni lanza', async () => {
    fijar('America/Lima');
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202' } });
    await asegurarZona('u1');
    await asegurarZona('u1');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

test('sincronizarZona mira al entrar y al volver a la app, y se puede parar', async () => {
  const remove = jest.fn();
  const oir = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove } as never);
  fijar('America/Lima');
  const parar = sincronizarZona('u1');
  await new Promise((r) => setImmediate(r));
  expect(rpc).toHaveBeenCalledTimes(1);
  fijar('Asia/Tokyo');
  oir.mock.calls[0]![1]('active');
  await new Promise((r) => setImmediate(r));
  expect(rpc).toHaveBeenLastCalledWith('set_timezone', { p_tz: 'Asia/Tokyo' });
  parar();
  expect(remove).toHaveBeenCalled();
});

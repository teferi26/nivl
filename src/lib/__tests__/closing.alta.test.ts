import { computeDayClose, rotosSeguidosAntes, type CloseInput } from '../closing';
import type { Quest } from '../types';

// Una misión no se juzga en días anteriores a su creación. Fechas sin zona
// ('2026-12-21T09:00:00'): hora local, igual en cualquier máquina.
const mision = (id: string, created_at: string | null, extra: Partial<Quest> = {}): Quest => ({
  id, user_id: 'u1', title: id, stat: 'FUE', difficulty: 'media',
  days_of_week: [1, 2, 3, 4, 5, 6, 7], requires_evidence: false, active: true,
  is_penalty: false, penalty_date: null, penalty_xp: null, is_bonus: false,
  acquired_at: null, acquired_streak: null, created_at, ...extra,
}) as unknown as Quest;

const cerrar = (p: Partial<CloseInput>) => computeDayClose({
  fromDate: '2026-12-20', today: '2026-12-21', quests: [], completedKeys: new Set(),
  streak: 12, perfectStreak: 0, stones: 0, freezeUntil: null, ...p,
});

const vieja = mision('vieja', '2026-12-01T10:00:00');
const nueva = mision('nueva', '2026-12-21T09:00:00');

describe('computeDayClose y la fecha de alta', () => {
  test('día 20 cumplido y misión creada el 21 antes del cierre: la racha sigue y no hay castigo', () => {
    const out = cerrar({ quests: [vieja, nueva], completedKeys: new Set(['2026-12-20|vieja']) });
    expect(out.streak).toBe(13);
    expect(out.streakLost).toBe(false);
    expect(out.penaltyXp).toBe(0);
    expect(out.missedTitles).toEqual([]);
    expect(out.perfectStreak).toBe(1);
  });

  test('solo misiones creadas hoy: ayer no se juzga, ni suma ni rompe ni gasta piedra', () => {
    const out = cerrar({ quests: [nueva], stones: 2 });
    expect(out).toMatchObject({ streak: 12, streakLost: false, penaltyXp: 0, stones: 2, stonesUsed: 0, diasCumplidos: 0 });
  });

  test('varios días pendientes: cuenta desde su día de alta, incluido', () => {
    const out = cerrar({
      fromDate: '2026-12-18', quests: [vieja, mision('media', '2026-12-19T23:30:00')],
      completedKeys: new Set(['2026-12-18|vieja', '2026-12-19|vieja', '2026-12-19|media', '2026-12-20|vieja']),
    });
    expect(out.porDia).toEqual([{ date: '2026-12-20', xp: 25 }]);
    expect(out.missedTitles).toEqual(['media']);
  });

  test('la nueva no agranda el margen de fallos de ayer', () => {
    // Tres misiones no perdonan ninguna; con la cuarta creada hoy (4 × 0,3) sí se perdonaría una.
    const tres = ['a', 'b', 'c'].map((id) => mision(id, '2026-12-01T10:00:00'));
    const out = cerrar({ quests: [...tres, nueva], completedKeys: new Set(['2026-12-20|a', '2026-12-20|b', '2026-12-20|nueva']) });
    expect(out.streakLost).toBe(true);
    expect(out.penaltyXp).toBe(25);
  });

  test.each([['vacía', ''], ['nula', null], ['ilegible', 'no-es-fecha']])(
    'sin fecha de alta (%s) la misión se sigue exigiendo',
    (_n, alta) => {
      const quests = [mision('q', alta)];
      expect(cerrar({ quests })).toMatchObject({ streak: 0, streakLost: true, penaltyXp: 25 });
      expect(rotosSeguidosAntes({ fromDate: '2026-12-20', quests, completedKeys: new Set(), freezeUntil: null })).toBe(3);
    },
  );
});

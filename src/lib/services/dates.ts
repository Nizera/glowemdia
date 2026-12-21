/** Datas em YYYY-MM-DD, sem fuso, como o Asaas espera nos vencimentos. */

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(dateOnly: string, days: number): string {
  const date = parseDateOnly(dateOnly);
  date.setUTCDate(date.getUTCDate() + days);
  return toDateOnly(date);
}

export function addMonths(dateOnly: string, months: number): string {
  const date = parseDateOnly(dateOnly);
  date.setUTCMonth(date.getUTCMonth() + months);
  return toDateOnly(date);
}

export function parseDateOnly(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

/**
 * Dias úteis (seg–sex) de `from` até `to`, sem contar `from` e contando
 * `to` se for dia útil. É a conta da janela de 2–10 dias úteis da
 * instrução de pagamento do Pix Automático manual.
 * TODO(produção): considerar feriados nacionais/bancários.
 */
export function businessDaysBetween(from: string, to: string): number {
  if (to <= from) return 0;
  let count = 0;
  let cursor = from;
  while (cursor < to) {
    cursor = addDays(cursor, 1);
    const day = parseDateOnly(cursor).getUTCDay();
    if (day !== 0 && day !== 6) count += 1;
  }
  return count;
}

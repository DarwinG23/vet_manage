// Fechas del inventario en día/mes/año con hora de 24 horas (hora de Ecuador).
const dateTimeFormat = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil',
  day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// 2026-12-09T17:12:37Z → 09/12/2026 12:12
export function formatDateTime(value: string) {
  const parts = Object.fromEntries(dateTimeFormat.formatToParts(new Date(value)).map(({ type, value: part }) => [type, part]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

// Fecha de calendario sin hora, como la caducidad: 2027-10-23 → 23/10/2027
export function formatDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

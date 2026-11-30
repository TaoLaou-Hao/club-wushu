// Calculs d'heure/date à Europe/Paris (gère l'heure d'été sans table de décalage).
const TZ = 'Europe/Paris';

function parts(date) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const o = {};
  for (const p of fmt.formatToParts(date)) o[p.type] = p.value;
  return { y: o.year, m: o.month, d: o.day, hour: Number(o.hour), minute: Number(o.minute) };
}

/** Heure (0-23) à Paris pour l'instant donné. */
export function parisHour(date = new Date()) {
  return parts(date).hour;
}

/** Date AAAA-MM-JJ à Paris pour l'instant donné. */
export function parisDate(date = new Date()) {
  const p = parts(date);
  return `${p.y}-${p.m}-${p.d}`;
}

/** Nombre de jours calendaires entre deux dates AAAA-MM-JJ (b - a). */
export function daysBetween(a, b) {
  const t = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/** Vrai s'il est 8 h (de 8h00 à 8h59) à Paris. */
export function isEightAmParis(date = new Date()) {
  return parisHour(date) === 8;
}

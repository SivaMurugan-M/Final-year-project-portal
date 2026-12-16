/**
 * Format a UTC ISO timestamp from MySQL into Indian Standard Time (Asia/Kolkata).
 */
export function formatIstDate(utcTimestamp) {
  if (!utcTimestamp) return '—';
  const date = new Date(utcTimestamp);
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

export function formatIstTime(utcTimestamp) {
  if (!utcTimestamp) return '—';
  const date = new Date(utcTimestamp);
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  }).format(date);
}

export function formatIstDateTime(utcTimestamp) {
  if (!utcTimestamp) return '—';
  const date = new Date(utcTimestamp);
  if (Number.isNaN(date.getTime())) return '—';

  return `${formatIstDate(date)}, ${formatIstTime(date)} IST`;
}

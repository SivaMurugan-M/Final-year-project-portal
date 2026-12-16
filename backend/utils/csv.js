const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

/**
 * Neutralize potential spreadsheet formula injection and wrap cell in RFC 4180 CSV quotes.
 */
function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (FORMULA_TRIGGER_RE.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Format a UTC Date or ISO timestamp into Indian Standard Time (Asia/Kolkata) date and time strings.
 */
function formatIstDateTime(utcTimestamp) {
  if (!utcTimestamp) {
    return { date: '', time: '' };
  }
  const dateObj = utcTimestamp instanceof Date ? utcTimestamp : new Date(utcTimestamp);
  if (Number.isNaN(dateObj.getTime())) {
    return { date: '', time: '' };
  }

  const date = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(dateObj);

  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  }).format(dateObj);

  return { date, time };
}

/**
 * Build an RFC 4180 CSV string from selection rows with UTF-8 BOM for Excel compatibility.
 */
function buildSelectionsCsv(rows) {
  const headers = [
    'Serial No',
    'Student Name',
    'Roll Number',
    'Department',
    'Project ID',
    'Project Title',
    'Domain',
    'Date (IST)',
    'Time (IST)',
    'Status'
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  rows.forEach((row, index) => {
    const { date, time } = formatIstDateTime(row.selected_at);
    const cells = [
      index + 1,
      row.selected_by || '',
      row.selected_roll_number || '',
      row.selected_department || '',
      row.project_code,
      row.title,
      row.domain_name,
      date,
      time,
      row.status
    ];
    lines.push(cells.map(escapeCsvCell).join(','));
  });

  // Prefix UTF-8 BOM so Microsoft Excel opens Unicode student names cleanly
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

module.exports = {
  escapeCsvCell,
  formatIstDateTime,
  buildSelectionsCsv
};

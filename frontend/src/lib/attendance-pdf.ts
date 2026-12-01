import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AttendanceRow, AttEmployee, clockOn, Letterhead, localToday, mins, PolicyAbsence, STATUS_LABEL, STATUSES } from './attendance';

/**
 * Attendance Report as an A4 portrait PDF. Print and Download PDF both use this one builder.
 * Uses jsPDF's built-in Helvetica, so only Latin text renders (Bangla names would not).
 */
export interface AttendancePdfInput {
  letterhead: Letterhead;
  timeZone: string;
  from: string;
  to: string;
  /** null = all departments */
  department: string | null;
  /** the employee picked in the filter, if any */
  employee: { name: string; employeeId: string } | null;
  rows: AttendanceRow[];
  policyAbsences: PolicyAbsence[];
  /** the server cut the list off at maxRows */
  truncated: boolean;
  maxRows: number;
}

const POLICY_LABEL = 'Policy absent';
const PAGE = { w: 210, h: 297, margin: 14, bottom: 18 };
const DARK: [number, number, number] = [30, 41, 59];

type Line = { date: string; status: string; cells: string[] };

const fmtDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const fmtDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short' });
const statusOrder = [...STATUSES.map((s) => STATUS_LABEL[s]), POLICY_LABEL];

function countBy(lines: { status: string }[]) {
  const n = new Map<string, number>();
  for (const l of lines) n.set(l.status, (n.get(l.status) ?? 0) + 1);
  return statusOrder.filter((s) => n.get(s)).map((s) => [s, n.get(s)!] as const);
}

/** Employees with their report lines, sorted by name; each employee's lines oldest first. */
function sections(input: AttendancePdfInput) {
  const by = new Map<number, { emp: AttEmployee; lines: Line[] }>();
  const add = (emp: AttEmployee, line: Line) => {
    const s = by.get(emp.id) ?? { emp, lines: [] };
    s.lines.push(line);
    by.set(emp.id, s);
  };
  const t = (iso: string | null, date: string) => (iso ? clockOn(iso, date, input.timeZone) : '-');
  for (const r of input.rows) {
    const label = STATUS_LABEL[r.status];
    add(r.employee, {
      date: r.date, status: label,
      cells: [fmtDate(r.date), fmtDay(r.date), t(r.checkIn, r.date), r.missingPunch ? 'missing' : t(r.checkOut, r.date), r.workMinutes ? mins(r.workMinutes) : '-', label],
    });
  }
  // policy-converted absences merge in by date, with the policy as the status and blank times
  for (const a of input.policyAbsences) {
    add(a.employee, { date: a.date, status: POLICY_LABEL, cells: [fmtDate(a.date), fmtDay(a.date), '', '', '', `${POLICY_LABEL} (${a.policy.name})`] });
  }
  const out = [...by.values()];
  for (const s of out) s.lines.sort((x, y) => (x.date === y.date ? (x.status === POLICY_LABEL ? 1 : -1) : x.date < y.date ? -1 : 1));
  return out.sort((x, y) => x.emp.user.name.localeCompare(y.emp.user.name) || x.emp.user.employeeId.localeCompare(y.emp.user.employeeId));
}

export function buildAttendancePdf(input: AttendancePdfInput): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const { w, h, margin, bottom } = PAGE;
  const right = w - margin;
  let y = margin;
  const finalY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const room = (need: number) => {
    if (y + need > h - bottom) {
      doc.addPage();
      y = margin;
    }
  };

  // 1. letterhead (the repo keeps no company logo, so there is none to draw)
  const lh = input.letterhead;
  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(0);
  doc.text(lh.name, w / 2, y + 5, { align: 'center' });
  y += 10;
  const contact = [lh.address, lh.phone && `Phone: ${lh.phone}`, lh.email && `Email: ${lh.email}`].filter(Boolean).join('  |  ');
  if (contact) {
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(70);
    const wrapped = doc.splitTextToSize(contact, w - margin * 2) as string[];
    doc.text(wrapped, w / 2, y, { align: 'center' });
    y += wrapped.length * 4;
  }
  doc.setDrawColor(...DARK).setLineWidth(0.6).line(margin, y, right, y);
  y += 7;

  // 2. title block
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(0);
  doc.text('Attendance Report', margin, y);
  y += 6;
  doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(40);
  doc.text(`Department: ${input.department ?? 'All Departments'}`, margin, y);
  y += 5;
  doc.text(`Period: ${fmtDate(input.from)} to ${fmtDate(input.to)}`, margin, y);
  doc.text(`Generated: ${new Date().toLocaleString('en-GB', { timeZone: input.timeZone, dateStyle: 'medium', timeStyle: 'short' })}`, right, y, { align: 'right' });
  y += 5;
  if (input.employee) {
    doc.text(`Employee: ${input.employee.name} (${input.employee.employeeId})`, margin, y);
    y += 5;
  }
  doc.setFontSize(8).setTextColor(110);
  doc.text(`Times are in ${input.timeZone}.`, margin, y);
  y += 4;
  if (input.truncated) {
    doc.setFont('helvetica', 'bold').setTextColor(180, 30, 30);
    doc.text(`Only the first ${input.maxRows.toLocaleString('en-GB')} records are included. Narrow the dates or department for a complete report.`, margin, y);
    y += 4;
  }
  y += 3;

  // 3. one section per employee
  const secs = sections(input);
  for (const s of secs) {
    // keep the header bar with at least the table head and one row
    room(7 + 7 + 6);
    doc.setFillColor(...DARK).rect(margin, y, w - margin * 2, 7, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(255);
    doc.text(`${s.emp.user.name}   ID: ${s.emp.user.employeeId}`, margin + 2, y + 4.8);
    doc.setFont('helvetica', 'normal');
    doc.text(s.emp.department?.name ?? 'No department', right - 2, y + 4.8, { align: 'right' });
    autoTable(doc, {
      startY: y + 7,
      theme: 'grid',
      head: [['Date', 'Day', 'Check In', 'Check Out', 'Work Hrs', 'Status']],
      body: s.lines.map((l) => l.cells),
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      margin: { left: margin, right: margin, top: margin, bottom },
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.4, textColor: 20, lineColor: 180, lineWidth: 0.2 },
      headStyles: { fillColor: [226, 232, 240], textColor: 20, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 14 }, 2: { cellWidth: 22 }, 3: { cellWidth: 22 }, 4: { cellWidth: 20 } },
    });
    y = finalY() + 4;
    room(5);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(60);
    doc.text([`Total: ${s.lines.length}`, ...countBy(s.lines).map(([k, n]) => `${k}: ${n}`)].join('    '), margin, y);
    y += 8;
  }

  // 4. overall summary
  if (secs.length > 1) {
    const all = secs.flatMap((s) => s.lines);
    room(8 + 12 + 8 * 3);
    doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(0);
    doc.text('Overall Summary', margin, y);
    y += 3;
    autoTable(doc, {
      startY: y,
      theme: 'grid',
      head: [['Item', 'Count']],
      body: [['Employees', String(secs.length)], ['Total records', String(all.length)], ...countBy(all).map(([k, n]) => [k, String(n)])],
      margin: { left: margin, right: margin, top: margin, bottom },
      tableWidth: 90,
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.4, textColor: 20, lineColor: 180, lineWidth: 0.2 },
      headStyles: { fillColor: [226, 232, 240], textColor: 20, fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'right' } },
    });
  }

  // 5. footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(120);
    doc.text(`Page ${i} of ${pages}`, w / 2, h - 8, { align: 'center' });
  }
  return doc;
}

export const attendancePdfName = () => `attendance-report-${localToday()}.pdf`;

export function downloadAttendancePdf(input: AttendancePdfInput) {
  buildAttendancePdf(input).save(attendancePdfName());
}

/** Opens the PDF in a new tab with the print dialog; downloads it instead when a popup blocker stops the tab. */
export function printAttendancePdf(input: AttendancePdfInput) {
  const doc = buildAttendancePdf(input);
  doc.autoPrint();
  const url = doc.output('bloburl') as unknown as string;
  const tab = window.open(url, '_blank');
  if (!tab) {
    URL.revokeObjectURL(url);
    doc.save(attendancePdfName());
    return false;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

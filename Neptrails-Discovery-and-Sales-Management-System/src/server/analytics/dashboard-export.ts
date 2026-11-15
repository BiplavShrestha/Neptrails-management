import type { PrismaClient } from "@prisma/client";

import type { AuthUser } from "@/server/auth/types";

import { getCombinedDashboardSection } from "./combined-dashboard";
import type { DashboardPeriod } from "./dashboard-period";

type Overview = {
  discoverySummary: null | { activeDiscoveries: number; discovery: number; verificationContact: number; ownershipClaim: number; makingBookable: number; everContacted: number | null };
  contactSummary: null | { noAnswerAttempts: number; wrongNumberAttempts: number };
  taskSummary: null | { pending: number; overdue: number };
};
type ChartItem = { key: string; label: string; count: number };
type Contact = { totalLogs: number; uniqueDiscoveries: number; buckets: ChartItem[] };
export type DashboardExportRow = { section: string; key: string; label: string; value: number; period: string };

export async function loadDashboardExportRows(client: PrismaClient, actor: AuthUser, period: DashboardPeriod): Promise<DashboardExportRow[]> {
  const [overview, phase, contact, tasks, migration] = await Promise.all([
    getCombinedDashboardSection(client, actor, "overview", period) as Promise<Overview>,
    getCombinedDashboardSection(client, actor, "phase", period) as Promise<ChartItem[] | null>,
    getCombinedDashboardSection(client, actor, "contact", period) as Promise<Contact | null>,
    getCombinedDashboardSection(client, actor, "tasks", period) as Promise<ChartItem[] | null>,
    getCombinedDashboardSection(client, actor, "migration", period) as Promise<ChartItem[] | null>,
  ]);
  const rows: DashboardExportRow[] = [];
  const contactRange = `${period.fromDate} to ${period.toDate} (Asia/Kathmandu)`;
  const add = (section: string, key: string, label: string, value: number, range = "Current") => rows.push({ section, key, label, value, period: range });
  if (overview.discoverySummary) {
    const d = overview.discoverySummary;
    add("KPI", "active", "Active Discoveries", d.activeDiscoveries);
    add("KPI", "discovery", "Discovery", d.discovery);
    add("KPI", "verificationContact", "Verification & Contact", d.verificationContact);
    add("KPI", "ownershipClaim", "Ownership Claim", d.ownershipClaim);
    add("KPI", "makingBookable", "Making Bookable", d.makingBookable);
    if (d.everContacted !== null) add("KPI", "contacted", "Ever Contacted", d.everContacted);
  }
  if (overview.taskSummary) {
    add("KPI", "pendingTasks", "Pending Tasks", overview.taskSummary.pending);
    add("KPI", "overdueTasks", "Overdue Tasks", overview.taskSummary.overdue);
  }
  if (overview.contactSummary) {
    add("KPI", "noAnswerAttempts", "No Answer Attempts", overview.contactSummary.noAnswerAttempts);
    add("KPI", "wrongNumberAttempts", "Wrong Number Attempts", overview.contactSummary.wrongNumberAttempts);
  }
  if (contact) {
    add("KPI", "contactLogs", "Contact Logs", contact.totalLogs, contactRange);
    add("KPI", "discoveriesContacted", "Discoveries Contacted", contact.uniqueDiscoveries, contactRange);
  }
  for (const item of migration ?? []) add("Migration KPI", item.key, item.label, item.count);
  for (const item of phase ?? []) add("Discovery phase chart", item.key, item.label, item.count);
  for (const item of contact?.buckets ?? []) add("Contact activity chart", item.key, item.label, item.count, contactRange);
  for (const item of tasks ?? []) add("Task status chart", item.key, item.label, item.count);
  return rows;
}

export function dashboardCsv(rows: DashboardExportRow[]): string {
  const cells = [["section", "key", "label", "value", "period"], ...rows.map((row) => [row.section, row.key, row.label, String(row.value), row.period])];
  return `\uFEFF${cells.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value: string) {
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function dashboardPdf(rows: DashboardExportRow[], period: DashboardPeriod): Uint8Array {
  const pages: string[][] = [];
  const lines = [
    "Neptrails Discovery and Sales Management System",
    "Dashboard summary",
    `Contact period: ${period.label} (${period.fromDate} to ${period.toDate}, Nepal time)`,
    "",
    ...rows.map((row) => `${row.section} | ${row.label} | ${row.value} | ${row.period}`),
  ];
  for (let index = 0; index < lines.length; index += 48) pages.push(lines.slice(index, index + 48));
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const pageIds: number[] = [];
  for (const page of pages) {
    const pageId = objects.length + 1;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    const commands = page.map((line, index) => `BT /F1 10 Tf 40 ${748 - index * 14} Td (${pdfText(line)}) Tj ET`).join("\n");
    const length = Buffer.byteLength(commands, "ascii");
    objects.push(`<< /Length ${length} >>\nstream\n${commands}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let document = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(document, "ascii"));
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(document, "ascii");
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document, "ascii");
}

function pdfText(value: string) {
  return value.normalize("NFKD").replace(/[^\x20-\x7E]/g, "-").replace(/[\\()]/g, (character) => `\\${character}`).slice(0, 105);
}

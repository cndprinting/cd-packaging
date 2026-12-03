// Job numbers the way FileMaker does them (Carrie 12/3/26): two-digit year, then a
// four-digit count that starts at 0001 each January, so the first job of 2027 is 270001.
// The CSR adds "-D" when the job will print on the digital press; a digital job takes the
// next number in the same count (270014, 270015-D, 270016).
//
// Through December 31, 2026 FileMaker is still the official system and hands out the real
// numbers, so until then Godzilla keeps its own PKG-2026-### numbers. They are plainly not
// FileMaker numbers, and the CSR types the FileMaker number over them.
//
// JOB_NUMBER_TEST_DATE (laptop copy only) lets the 2027 numbering be tried before January.

const START_YEAR = 2027;

function today(): Date {
  const t = process.env.JOB_NUMBER_TEST_DATE;
  const d = t ? new Date(`${t}T12:00:00`) : new Date();
  return isNaN(d.getTime()) ? new Date() : d;
}

/** Florida calendar year, so a job entered late on December 31 is not numbered for the next year. */
function plantYear(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric" }).format(d));
}

export async function nextJobNumber(prisma: any, opts: { digital?: boolean } = {}): Promise<string> {
  const year = plantYear(today());
  if (year < START_YEAR) {
    const prefix = `PKG-${year}-`;
    const rows = await prisma.job.findMany({ where: { jobNumber: { startsWith: prefix } }, select: { jobNumber: true } });
    const max = rows.reduce((m: number, r: any) => { const n = Number(String(r.jobNumber).slice(prefix.length)); return Number.isInteger(n) && n > m && n < 100000 ? n : m; }, 99);
    return `${prefix}${String(max + 1).padStart(3, "0")}`;
  }
  const yy = String(year % 100).padStart(2, "0");
  const rows = await prisma.job.findMany({ where: { jobNumber: { startsWith: yy } }, select: { jobNumber: true } });
  // 270001, 270001-D and a FileMaker-style repeat like 270001-2 all count as number 1.
  const shape = new RegExp(`^${yy}(\\d{4})(-D)?(-\\d+)?$`, "i");
  const max = rows.reduce((m: number, r: any) => { const hit = shape.exec(String(r.jobNumber).trim()); const n = hit ? Number(hit[1]) : 0; return n > m ? n : m; }, 0);
  return `${yy}${String(max + 1).padStart(4, "0")}${opts.digital ? "-D" : ""}`;
}

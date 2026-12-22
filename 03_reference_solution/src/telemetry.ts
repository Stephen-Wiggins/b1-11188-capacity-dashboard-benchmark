export interface ShiftHourPoint {
  hour: number;
  utilPct: number;
}

export interface CapacityRun {
  id: string;
  plant: string;
  lineType: "CNC" | "SMT" | "Assembly";
  plannedHours: number;
  utilizationPct: number;
  oeePct: number;
  ageDays: number;
  weekBucket: string;
  balanceStatus: "Open" | "Investigating" | "Balanced";
  series: ShiftHourPoint[];
}

export function isBottleneck(r: CapacityRun, ceilingPct: number): boolean {
  return r.utilizationPct > ceilingPct;
}

export function buildCapacityCsv(rows: CapacityRun[], ceilingPct: number): string {
  const header = [
    "shift_id",
    "plant",
    "line_type",
    "planned_hours",
    "utilization_pct",
    "oee_pct",
    "is_bottleneck",
    "week_bucket",
    "balance_status",
  ].join(",");

  const body = rows.map((r) =>
    [
      r.id,
      r.plant,
      r.lineType,
      r.plannedHours,
      r.utilizationPct.toFixed(1),
      r.oeePct.toFixed(1),
      isBottleneck(r, ceilingPct) ? "BOTTLENECK" : "HEALTHY",
      r.weekBucket,
      r.balanceStatus,
    ].join(","),
  );

  return `\uFEFF${[header, ...body].join("\n")}\n`;
}

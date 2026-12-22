import { useEffect, useMemo, useState } from "react";
import rawRuns from "./data/capacity_runs.json";
import { buildCapacityCsv, CapacityRun, isBottleneck } from "./telemetry";

type TimeWindow = "7D" | "30D" | "90D" | "ALL";

const LINE_COLORS: Record<string, string> = {
  CNC: "#0052D9",
  SMT: "#0E8A78",
  Assembly: "#4F46E5",
};

const PLANTS = ["Suzhou-Fab1", "Munich-Cell2", "Austin-Line3", "Osaka-Bay4", "Monterrey-Bay5"] as const;

export function App() {
  const [runs, setRuns] = useState<CapacityRun[]>(() => rawRuns as CapacityRun[]);
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("ALL");
  const [plantFilter, setPlantFilter] = useState<string>("ALL");
  const [lineFilter, setLineFilter] = useState<string>("ALL");
  const [crossPlant, setCrossPlant] = useState<string | null>(null);
  const [crossLine, setCrossLine] = useState<string | null>(null);
  const [ceilingPct, setCeilingPct] = useState<number>(85);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tickCount, setTickCount] = useState<number>(0);
  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const [hoverInfo, setHoverInfo] = useState<string>("");
  const [csvStatus, setCsvStatus] = useState<string>("");

  const stepTick = () => setTickCount((c) => c + 1);

  useEffect(() => {
    if (!autoPlay) return;
    const t = window.setInterval(() => setTickCount((c) => c + 1), 1500);
    return () => window.clearInterval(t);
  }, [autoPlay]);

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  const baseFiltered = useMemo(() => {
    return runs.filter((r) => {
      if (timeWindow === "7D" && r.ageDays > 7) return false;
      if (timeWindow === "30D" && r.ageDays > 30) return false;
      if (timeWindow === "90D" && r.ageDays > 90) return false;
      if (plantFilter !== "ALL" && r.plant !== plantFilter) return false;
      if (lineFilter !== "ALL" && r.lineType !== lineFilter) return false;
      return true;
    });
  }, [runs, timeWindow, plantFilter, lineFilter]);

  const filtered = useMemo(() => {
    return baseFiltered.filter((r) => {
      if (crossPlant && r.plant !== crossPlant) return false;
      if (crossLine && r.lineType !== crossLine) return false;
      return true;
    });
  }, [baseFiltered, crossPlant, crossLine]);

  const totalCount = filtered.length;
  const bottleneckCount = filtered.filter((r) => isBottleneck(r, ceilingPct)).length;
  const healthyPct = totalCount > 0 ? (((totalCount - bottleneckCount) / totalCount) * 100).toFixed(1) : "0.0";
  const avgOee = totalCount > 0 ? (filtered.reduce((acc, r) => acc + r.oeePct, 0) / totalCount).toFixed(1) : "0.0";

  const weeklyData = useMemo(() => {
    const map = new Map<string, { week: string; total: number; bottleneck: number; healthy: number }>();
    for (const r of filtered) {
      const cur = map.get(r.weekBucket) ?? { week: r.weekBucket, total: 0, bottleneck: 0, healthy: 0 };
      cur.total += 1;
      if (isBottleneck(r, ceilingPct)) cur.bottleneck += 1;
      else cur.healthy += 1;
      map.set(r.weekBucket, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.week.localeCompare(b.week));
  }, [filtered, ceilingPct]);

  const plantStats = useMemo(() => {
    const src = baseFiltered.filter((r) => !crossLine || r.lineType === crossLine);
    return PLANTS.map((p) => {
      const sub = src.filter((r) => r.plant === p);
      const bottleneck = sub.filter((r) => isBottleneck(r, ceilingPct)).length;
      return { plant: p, total: sub.length, bottleneck, healthy: sub.length - bottleneck };
    });
  }, [baseFiltered, crossLine, ceilingPct]);

  const lineStats = useMemo(() => {
    const src = baseFiltered.filter((r) => !crossPlant || r.plant === crossPlant);
    const denom = Math.max(src.length, 1);
    return (["CNC", "SMT", "Assembly"] as const).map((lt) => {
      const count = src.filter((r) => r.lineType === lt).length;
      return { lineType: lt, count, pct: (count / denom) * 100, color: LINE_COLORS[lt] };
    });
  }, [baseFiltered, crossPlant]);

  const sortedRows = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const ba = isBottleneck(a, ceilingPct) ? 1 : 0;
      const bb = isBottleneck(b, ceilingPct) ? 1 : 0;
      if (ba !== bb) return bb - ba;
      return b.utilizationPct - a.utilizationPct;
    });
  }, [filtered, ceilingPct]);

  const selectedRun = useMemo(() => runs.find((r) => r.id === selectedId) ?? null, [runs, selectedId]);

  const updateBalance = (id: string, nextStatus: "Open" | "Investigating" | "Balanced") => {
    setRuns((prev) => prev.map((r) => (r.id === id ? { ...r, balanceStatus: nextStatus } : r)));
  };

  const handleExportCsv = () => {
    const csv = buildCapacityCsv(sortedRows, ceilingPct);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `forgeflow-capacity-${timeWindow.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setCsvStatus(`已导出 ${sortedRows.length} 条产线班次产能明细 CSV（瓶颈阈值 ${ceilingPct}%）`);
  };

  let accPct = 0;
  const donutSegments = lineStats.map((item) => {
    const r = 52;
    const circ = 2 * Math.PI * r;
    const segLen = (item.pct / 100) * circ;
    const offset = -((accPct / 100) * circ);
    accPct += item.pct;
    return { ...item, circ, segLen, offset };
  });

  const maxWeekVal = Math.max(...weeklyData.map((w) => Math.max(w.healthy, w.bottleneck)), 1);
  const maxPlantTotal = Math.max(...plantStats.map((p) => p.total), 1);

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header className="topbar">
        <div className="topbar-inner">
          <div>
            <div style={{ fontSize: 17, fontWeight: 800 }}>ForgeFlow MES · 多厂区产能利用率与 OEE 控台</div>
            <div style={{ fontSize: 12, color: "#94A3B8" }}>Multi-Plant Utilization, Bottleneck Shift &amp; OEE Telemetry (100% Synthetic)</div>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span className="tabular-nums" data-testid="tick-badge" style={{ fontSize: 12, color: "#5EEAD4" }}>
              巡检步进 Tick #{tickCount}
            </span>
            <button type="button" data-testid="step-tick-btn" className="btn-secondary" onClick={stepTick}>单步巡检 +1</button>
            <button type="button" data-testid="autoplay-btn" className="btn-secondary" onClick={() => setAutoPlay((v) => !v)}>
              {autoPlay ? "暂停自动回放" : "开启自动回放"}
            </button>
            <button type="button" data-testid="export-csv-btn" className="btn-primary" onClick={handleExportCsv}>
              导出当前明细 CSV
            </button>
          </div>
        </div>
      </header>

      <main className="main-wrap">
        <section className="filter-panel" aria-label="产线全局控制">
          <div className="chip-group">
            <strong style={{ fontSize: 12 }}>时间窗：</strong>
            {(["7D", "30D", "90D", "ALL"] as const).map((tw) => (
              <button key={tw} type="button" data-window-btn={tw} className={`chip-btn ${timeWindow === tw ? "active" : ""}`} onClick={() => setTimeWindow(tw)}>
                {tw}
              </button>
            ))}
          </div>

          <div className="chip-group">
            <label htmlFor="plant-select" style={{ fontSize: 12, fontWeight: 700 }}>厂区：</label>
            <select
              id="plant-select"
              value={plantFilter}
              onChange={(e) => setPlantFilter(e.target.value)}
              style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid #DCE4F0", fontSize: 12 }}
            >
              <option value="ALL">全部厂区 (5)</option>
              {PLANTS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          <div className="chip-group">
            <strong style={{ fontSize: 12 }}>工艺线：</strong>
            {(["ALL", "CNC", "SMT", "Assembly"] as const).map((lt) => (
              <button key={lt} type="button" data-line-btn={lt} className={`chip-btn ${lineFilter === lt ? "active" : ""}`} onClick={() => setLineFilter(lt)}>
                {lt}
              </button>
            ))}
          </div>

          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
            <label htmlFor="ceiling-slider" style={{ fontSize: 12, fontWeight: 700 }}>
              过载瓶颈阈值：<span className="tabular-nums" data-testid="ceiling-val">{ceilingPct}%</span>
            </label>
            <input
              id="ceiling-slider"
              type="range"
              min={75}
              max={95}
              step={5}
              value={ceilingPct}
              onChange={(e) => setCeilingPct(Number(e.target.value))}
              style={{ width: 125, accentColor: "#0052D9" }}
            />
          </div>
        </section>

        {(crossPlant || crossLine || csvStatus || hoverInfo) && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
            {(crossPlant || crossLine) && (
              <button
                type="button"
                data-testid="clear-cross-filter"
                className="btn-primary"
                onClick={() => {
                  setCrossPlant(null);
                  setCrossLine(null);
                }}
              >
                清除交叉过滤 ({[crossPlant, crossLine].filter(Boolean).join(" · ")}) ×
              </button>
            )}
            {hoverInfo && <span data-testid="hover-status" style={{ fontSize: 12, fontWeight: 700, color: "#0052D9" }}>{hoverInfo}</span>}
            {csvStatus && <span data-testid="csv-status" style={{ fontSize: 12, fontWeight: 700, color: "#0E8A78" }}>{csvStatus}</span>}
          </div>
        )}

        <section className="kpi-grid">
          <div className="card">
            <div style={{ fontSize: 12, color: "#475569" }}>排班监测总班次 (Filtered Shifts)</div>
            <div className="tabular-nums" data-testid="kpi-total" style={{ fontSize: 28, fontWeight: 800 }}>{totalCount}</div>
          </div>
          <div className="card">
            <div style={{ fontSize: 12, color: "#475569" }}>稳态产能占比 (Healthy %)</div>
            <div className="tabular-nums" data-testid="kpi-healthy" style={{ fontSize: 28, fontWeight: 800, color: "#0E8A78" }}>{healthyPct}%</div>
          </div>
          <div className="card">
            <div style={{ fontSize: 12, color: "#475569" }}>瓶颈超负荷班次 (&gt; {ceilingPct}%)</div>
            <div className="tabular-nums" data-testid="kpi-bottlenecks" style={{ fontSize: 28, fontWeight: 800, color: "#DC2626" }}>{bottleneckCount}</div>
          </div>
          <div className="card">
            <div style={{ fontSize: 12, color: "#475569" }}>平均设备综合效率 (Avg OEE)</div>
            <div className="tabular-nums" data-testid="kpi-oee" style={{ fontSize: 28, fontWeight: 800, color: "#0052D9" }}>{avgOee}%</div>
          </div>
        </section>

        <section className="charts-row">
          <article className="card" data-testid="chart-weekly">
            <h2 className="card-title">Chart A · 周度稳态班次数与瓶颈过载趋势</h2>
            <p className="card-sub">青蓝色柱状为周稳态达标班次数，红色折线为超出 {ceilingPct}% 阈值过载告警班次</p>
            <svg viewBox="0 0 640 210" style={{ width: "100%", height: "auto", display: "block" }}>
              <line x1="36" y1="172" x2="620" y2="172" stroke="#CBD5E1" />
              {weeklyData.map((d, idx) => {
                const bw = weeklyData.length > 0 ? Math.min(34, 520 / weeklyData.length - 8) : 24;
                const x = 44 + idx * (570 / Math.max(weeklyData.length, 1));
                const bh = (d.healthy / maxWeekVal) * 130;
                const y = 172 - bh;
                return (
                  <g
                    key={d.week}
                    data-week-bar={d.week}
                    data-week-healthy={d.healthy}
                    data-week-bottleneck={d.bottleneck}
                    onMouseEnter={() => setHoverInfo(`${d.week}：稳态 ${d.healthy} 班，瓶颈过载 ${d.bottleneck} 班`)}
                    onMouseLeave={() => setHoverInfo("")}
                  >
                    <rect x={x} y={y} width={bw} height={bh} rx="4" fill="#3B82F6" />
                    <text x={x + bw / 2} y="190" textAnchor="middle" fontSize="10" fill="#475569">{d.week}</text>
                  </g>
                );
              })}
              {weeklyData.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="2.5"
                  points={weeklyData
                    .map((d, idx) => {
                      const bw = Math.min(34, 520 / weeklyData.length - 8);
                      const x = 44 + idx * (570 / Math.max(weeklyData.length, 1)) + bw / 2;
                      const y = 172 - (d.bottleneck / maxWeekVal) * 130;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(" ")}
                />
              )}
            </svg>
          </article>

          <article className="card" data-testid="chart-donut">
            <h2 className="card-title">Chart C · 产线工艺结构分布（点击交叉过滤）</h2>
            <p className="card-sub">按 CNC / SMT / Assembly 划分，点击联动过滤全盘视图</p>
            <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
              <svg viewBox="0 0 150 150" width="150" height="150" style={{ flexShrink: 0 }}>
                <g transform="rotate(-90 75 75)">
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.lineType}
                      data-donut-line={seg.lineType}
                      cx="75"
                      cy="75"
                      r="52"
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth={crossLine === seg.lineType ? 26 : 20}
                      strokeDasharray={`${seg.segLen} ${seg.circ}`}
                      strokeDashoffset={seg.offset}
                      style={{ cursor: "pointer", opacity: crossLine && crossLine !== seg.lineType ? 0.35 : 1 }}
                      onClick={() => setCrossLine((cur) => (cur === seg.lineType ? null : seg.lineType))}
                    />
                  ))}
                </g>
                <text x="75" y="79" textAnchor="middle" fontSize="14" fontWeight="800" fill="#0F172A">{totalCount}</text>
              </svg>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
                {lineStats.map((b) => (
                  <button
                    key={b.lineType}
                    type="button"
                    data-legend-line={b.lineType}
                    className={`chip-btn ${crossLine === b.lineType ? "active" : ""}`}
                    style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}
                    onClick={() => setCrossLine((cur) => (cur === b.lineType ? null : b.lineType))}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: b.color, display: "inline-block" }} />
                      {b.lineType}
                    </span>
                    <span className="tabular-nums">{b.count} ({b.pct.toFixed(0)}%)</span>
                  </button>
                ))}
              </div>
            </div>
          </article>
        </section>

        <section className="charts-row-equal">
          <article className="card" data-testid="chart-plants">
            <h2 className="card-title">Chart B · 5 大制造厂区产能负荷与瓶颈对比（点击过滤）</h2>
            <p className="card-sub">青色为稳态运转班次，红色为高负荷瓶颈班次</p>
            <svg viewBox="0 0 500 200" style={{ width: "100%", height: "auto", display: "block" }}>
              {plantStats.map((ps, i) => {
                const y = 14 + i * 36;
                const totalW = (ps.total / maxPlantTotal) * 240;
                const healthyW = (ps.healthy / maxPlantTotal) * 240;
                const excW = Math.max(totalW - healthyW, 0);
                const selected = crossPlant === ps.plant;
                return (
                  <g
                    key={ps.plant}
                    data-plant-bar={ps.plant}
                    style={{ cursor: "pointer", opacity: crossPlant && !selected ? 0.4 : 1 }}
                    onClick={() => setCrossPlant((cur) => (cur === ps.plant ? null : ps.plant))}
                  >
                    <text x="6" y={y + 16} fontSize="12" fontWeight={selected ? "800" : "600"} fill="#0F172A">{ps.plant}</text>
                    <rect x="130" y={y + 4} width={healthyW} height="16" rx="3" fill="#0E8A78" />
                    <rect x={130 + healthyW} y={y + 4} width={excW} height="16" rx="3" fill="#DC2626" />
                    <text data-plant-count-label x={136 + totalW} y={y + 16} fontSize="11" fontFamily="monospace" fill="#475569">
                      {ps.total} ({ps.bottleneck} err)
                    </text>
                  </g>
                );
              })}
            </svg>
          </article>

          <article className="card" data-testid="chart-topology">
            <h2 className="card-title">Chart D · 厂区工单流向与瓶颈负载拓扑</h2>
            <p className="card-sub">汇总 5 座工厂的班次负载密度及超限态势</p>
            <svg viewBox="0 0 500 200" style={{ width: "100%", height: "auto", display: "block", background: "#091322", borderRadius: 8 }}>
              {plantStats.map((ps, i) => {
                const y = 24 + i * 36;
                const ratio = ps.total > 0 ? ps.bottleneck / ps.total : 0;
                const col = ratio > 0.5 ? "#EF4444" : "#14B8A6";
                return (
                  <g key={ps.plant}>
                    <circle cx="38" cy={y} r="6" fill="#38BDF8" />
                    <text x="52" y={y + 4} fontSize="11" fontFamily="monospace" fill="#E2E8F0">{ps.plant}</text>
                    <line x1="176" y1={y} x2="368" y2={y} stroke={col} strokeWidth={Math.max(2, Math.min(7, ps.total / 4))} strokeDasharray="6 3" />
                    <circle cx="384" cy={y} r="6" fill={col} />
                    <text data-topo-count x="400" y={y + 4} fontSize="11" fontFamily="monospace" fill="#FCD34D">{ps.total}班</text>
                  </g>
                );
              })}
            </svg>
          </article>
        </section>

        <section className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              班次产能利用明细（共 <span data-testid="table-count">{sortedRows.length}</span> 条 · 瓶颈优先）
            </h2>
            <span style={{ fontSize: 12, color: "#475569" }}>点击任意班次行打开 12 小时利用率曲线与排班均衡状态</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>班次编号</th>
                  <th>厂区</th>
                  <th>工艺线</th>
                  <th>周次</th>
                  <th>计划工时</th>
                  <th>利用率</th>
                  <th>OEE</th>
                  <th>负荷判定</th>
                  <th>均衡状态</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.slice(0, 20).map((r) => {
                  const over = isBottleneck(r, ceilingPct);
                  return (
                    <tr key={r.id} className="clickable-row" data-shift-row={r.id} onClick={() => setSelectedId(r.id)}>
                      <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{r.id}</td>
                      <td>{r.plant}</td>
                      <td>{r.lineType}</td>
                      <td>{r.weekBucket}</td>
                      <td className="tabular-nums">{r.plannedHours} h</td>
                      <td className="tabular-nums" style={{ color: over ? "#DC2626" : "#0F172A", fontWeight: 700 }}>{r.utilizationPct.toFixed(1)}%</td>
                      <td className="tabular-nums">{r.oeePct.toFixed(1)}%</td>
                      <td>
                        <span className={`pill ${over ? "bottleneck" : "healthy"}`}>
                          {over ? "过载瓶颈" : "稳态均衡"}
                        </span>
                      </td>
                      <td data-row-status={r.id}>{r.balanceStatus}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {selectedRun && (
        <div
          className="drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedId(null);
          }}
        >
          <div className="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="shift-drawer-title">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h2 id="shift-drawer-title" style={{ margin: 0, fontSize: 18 }}>班次负荷详情 · {selectedRun.id}</h2>
              <button type="button" data-testid="drawer-close-btn" className="chip-btn" onClick={() => setSelectedId(null)}>关闭</button>
            </div>
            <p style={{ fontSize: 13, color: "#475569", marginTop: 0 }}>
              厂区 {selectedRun.plant} · {selectedRun.lineType} · OEE {selectedRun.oeePct.toFixed(1)}%
            </p>
            <h3 style={{ fontSize: 14, marginBottom: 8 }}>12 小时工位负载利用率曲线 (%)</h3>
            <svg viewBox="0 0 380 140" data-testid="drawer-curve-svg" style={{ width: "100%", height: "auto", background: "#F8FAFC", borderRadius: 10 }}>
              <polyline
                fill="none"
                stroke="#0052D9"
                strokeWidth="2.5"
                points={selectedRun.series
                  .map((pt, i) => `${24 + i * 30},${(120 - ((pt.utilPct - 55) / 50) * 90).toFixed(1)}`)
                  .join(" ")}
              />
              {selectedRun.series.map((pt, i) => (
                <circle key={pt.hour} cx={24 + i * 30} cy={120 - ((pt.utilPct - 55) / 50) * 90} r="3.5" fill="#0E8A78" />
              ))}
            </svg>
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>排班调度流转</div>
              <div style={{ display: "flex", gap: 8 }}>
                {(["Open", "Investigating", "Balanced"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    data-status-btn={st}
                    className={`chip-btn ${selectedRun.balanceStatus === st ? "active" : ""}`}
                    onClick={() => updateBalance(selectedRun.id, st)}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

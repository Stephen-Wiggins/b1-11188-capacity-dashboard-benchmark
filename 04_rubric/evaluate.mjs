import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SOL_DIR = path.join(ROOT, "03_reference_solution");
const require = createRequire(path.join(SOL_DIR, "package.json"));
const { chromium } = require("playwright");

const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

async function run() {
  const results = [];
  const record = (id, pass, detail) => {
    results.push({ id, status: pass ? "PASS" : "FAIL", detail });
  };

  const aSha = sha256(path.join(ROOT, "02_assets/data/capacity_runs.json"));
  const bSha = sha256(path.join(SOL_DIR, "src/data/capacity_runs.json"));
  record("Q-10", aSha === bSha, `parity=${aSha === bSha}`);

  let buildOk = false;
  try {
    execSync("npm run typecheck && npm run build", { cwd: SOL_DIR, stdio: "pipe" });
    buildOk = fs.existsSync(path.join(SOL_DIR, "dist/index.html"));
  } catch (err) {
    console.error("Q-09 build failed:", err?.message || err);
  }
  record("Q-09", buildOk, `tscAndViteBuildExit0=${buildOk}`);

  const rawRuns = JSON.parse(fs.readFileSync(path.join(ROOT, "02_assets/data/capacity_runs.json"), "utf-8"));
  const computeExpectedWeeks = (rows, thr = 85) => {
    const map = new Map();
    for (const r of rows) {
      const cur = map.get(r.weekBucket) || { week: r.weekBucket, healthy: 0, bottleneck: 0 };
      if (r.utilizationPct > thr) cur.bottleneck += 1;
      else cur.healthy += 1;
      map.set(r.weekBucket, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.week.localeCompare(b.week));
  };
  const expTotal = rawRuns.length;
  const expBn = rawRuns.filter((r) => r.utilizationPct > 85).length;
  const expPct = (((expTotal - expBn) / expTotal) * 100).toFixed(1);
  const exp7d = rawRuns.filter((r) => r.ageDays <= 7);
  const exp30d = rawRuns.filter((r) => r.ageDays <= 30);
  const exp90d = rawRuns.filter((r) => r.ageDays <= 90);
  const exp80Bn = rawRuns.filter((r) => r.utilizationPct > 80).length;
  const exp80Pct = (((expTotal - exp80Bn) / expTotal) * 100).toFixed(1);
  const exp90Bn = rawRuns.filter((r) => r.utilizationPct > 90).length;
  const exp90Pct = (((expTotal - exp90Bn) / expTotal) * 100).toFixed(1);

  const previewProc = spawn("npm", ["run", "preview"], {
    cwd: SOL_DIR,
    stdio: "ignore",
    detached: true,
  });

  const baseUrl = "http://127.0.0.1:4184";
  let browser;
  try {
    await waitForServer(baseUrl);
    const launchOpts = fs.existsSync(MAC_CHROME)
      ? { executablePath: MAC_CHROME, headless: true }
      : { headless: true };
    browser = await chromium.launch(launchOpts);

    const ssDir = path.join(ROOT, "docs/screenshots");
    fs.mkdirSync(ssDir, { recursive: true });

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
    page.on("pageerror", (err) => pageErrors.push(String(err)));

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="kpi-total"]');

    const deskM = await page.evaluate(() => ({
      headerBg: getComputedStyle(document.querySelector("header.topbar")).backgroundColor,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    record("V-01", deskM.headerBg.includes("9, 19, 34"), `headerBg=${deskM.headerBg}`);
    record("V-10", deskM.scrollW <= deskM.innerW, `scrollW=${deskM.scrollW}/${deskM.innerW}`);

    const baseTotal = await page.getByTestId("kpi-total").textContent();
    const baseHealthy = await page.getByTestId("kpi-healthy").textContent();
    const baseBn = await page.getByTestId("kpi-bottlenecks").textContent();
    record("V-02", baseTotal === String(expTotal) && baseHealthy === `${expPct}%`, `KPI=${baseTotal}/${baseHealthy}/${baseBn}`);
    record("Q-02", baseTotal === String(expTotal) && baseBn === String(expBn) && baseHealthy === `${expPct}%`, `${baseTotal}/${baseBn}/${baseHealthy}`);

    const readWeeklyDom = async () =>
      page.locator('[data-testid="chart-weekly"] g[data-week-bar]').evaluateAll((els) =>
        els.map((el) => ({
          week: el.getAttribute("data-week-bar") || "",
          label: (el.querySelector("text")?.textContent || "").trim(),
          healthy: Number(el.getAttribute("data-week-healthy") || 0),
          bottleneck: Number(el.getAttribute("data-week-bottleneck") || 0),
          barHeight: Number(el.querySelector("rect")?.getAttribute("height") || 0),
        })),
      );
    const weeksMatch = (actual, expected) =>
      actual.length === expected.length &&
      expected.every(
        (exp, i) =>
          actual[i].week === exp.week &&
          actual[i].label === exp.week &&
          actual[i].healthy === exp.healthy &&
          actual[i].bottleneck === exp.bottleneck &&
          (exp.healthy === 0 ? actual[i].barHeight === 0 : actual[i].barHeight > 0),
      );

    const expAllWeeks = computeExpectedWeeks(rawRuns, 85);
    const domAllWeeks = await readWeeklyDom();
    const weeklyAllMatch = weeksMatch(domAllWeeks, expAllWeeks);
    const weeklyBars = await page.locator('[data-testid="chart-weekly"] rect').count();
    const plantBars = await page.locator("[data-plant-bar]").count();
    const donutSegs = await page.locator("[data-donut-line]").count();
    const topoLines = await page.locator('[data-testid="chart-topology"] line').count();

    const contrastStats = await page.evaluate(() => {
      const parseRgb = (str) => (str.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => {
        const s = [r, g, b].map((c) => {
          const v = c / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
      };
      const ratio = (fg, bg) => {
        const l1 = lum(parseRgb(fg));
        const l2 = lum(parseRgb(bg));
        return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
      };
      const hdr = getComputedStyle(document.querySelector("header.topbar"));
      const pill = getComputedStyle(document.querySelector("span.pill.bottleneck"));
      return { headerRatio: ratio(hdr.color, hdr.backgroundColor), pillRatio: ratio(pill.color, pill.backgroundColor) };
    });

    record("V-03", weeklyBars >= 8 && weeklyAllMatch, `weeklyBars=${weeklyBars}, allWeeksExact=${weeklyAllMatch}`);
    record("V-04", plantBars === 5, `plantBars=${plantBars}`);
    record("V-05", donutSegs === 3, `donutSegs=${donutSegs}`);
    record("V-06", topoLines === 5, `topoLines=${topoLines}`);
    record("V-07", (await page.locator("span.pill").count()) > 0, "pill badges present");
    record("V-12", contrastStats.headerRatio >= 4.5 && contrastStats.pillRatio >= 4.5, `header=${contrastStats.headerRatio}:1, pill=${contrastStats.pillRatio}:1`);
    await page.screenshot({ path: path.join(ssDir, "01_dashboard_overview.png"), fullPage: false });

    const box = await page.locator('[data-testid="chart-weekly"] rect').first().boundingBox();
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const hoverText = await page.evaluate(() => document.body.innerText.includes("瓶颈过载"));
    record("F-07", hoverText, `hoverText=${hoverText}`);

    await page.click('button[data-window-btn="7D"]');
    const c7d = await page.getByTestId("kpi-total").textContent();
    const tbl7d = await page.getByTestId("table-count").textContent();
    const donut7d = await page.locator('[data-testid="chart-donut"] svg text').textContent();
    const exp7dWeeks = computeExpectedWeeks(exp7d, 85);
    const dom7dWeeks = await readWeeklyDom();
    const w7dExact = weeksMatch(dom7dWeeks, exp7dWeeks);
    const plant7dSum = await page.locator('[data-testid="chart-plants"] svg text[data-plant-count-label]').evaluateAll((els) =>
      els.reduce((acc, el) => {
        const m = (el.textContent || "").match(/^(\d+)\s*\(/);
        return acc + (m ? Number(m[1]) : 0);
      }, 0),
    );
    const topo7dSum = await page.locator('[data-testid="chart-topology"] svg text[data-topo-count]').evaluateAll((els) =>
      els.reduce((acc, el) => {
        const m = (el.textContent || "").match(/^(\d+)班/);
        return acc + (m ? Number(m[1]) : 0);
      }, 0),
    );
    await page.click('button[data-window-btn="30D"]');
    const c30d = await page.getByTestId("kpi-total").textContent();
    await page.click('button[data-window-btn="90D"]');
    const c90d = await page.getByTestId("kpi-total").textContent();
    await page.click('button[data-window-btn="ALL"]');

    record(
      "F-01",
      c7d === String(exp7d.length) &&
        tbl7d === String(exp7d.length) &&
        donut7d === String(exp7d.length) &&
        w7dExact &&
        plant7dSum === exp7d.length &&
        topo7dSum === exp7d.length &&
        c30d === String(exp30d.length) &&
        c90d === String(exp90d.length),
      `7D=${c7d}/tbl=${tbl7d}/w7dExact=${w7dExact}/plant=${plant7dSum}/donut=${donut7d}/topo=${topo7dSum}, 30D=${c30d}, 90D=${c90d}`,
    );
    record("Q-03", c7d === String(exp7d.length) && c30d === String(exp30d.length), `7D=${c7d}, 30D=${c30d}`);

    await page.selectOption("#plant-select", "Osaka-Bay4");
    const osakaC = await page.getByTestId("kpi-total").textContent();
    await page.selectOption("#plant-select", "ALL");
    await page.click('button[data-line-btn="Assembly"]');
    const asmC = await page.getByTestId("kpi-total").textContent();
    await page.click('button[data-line-btn="ALL"]');
    record("F-02", osakaC === "24", `osaka=${osakaC}`);
    record("F-03", asmC === "40", `asm=${asmC}`);

    const setCeiling = async (val) => {
      await page.evaluate((v) => {
        const el = document.getElementById("ceiling-slider");
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
        setter.call(el, String(v));
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }, val);
    };
    await setCeiling(80);
    const bn80 = await page.getByTestId("kpi-bottlenecks").textContent();
    const h80 = await page.getByTestId("kpi-healthy").textContent();
    await setCeiling(90);
    const bn90 = await page.getByTestId("kpi-bottlenecks").textContent();
    const h90 = await page.getByTestId("kpi-healthy").textContent();
    await setCeiling(85);
    record("F-13", bn80 === String(exp80Bn) && bn90 === String(exp90Bn), `80=${bn80}, 90=${bn90}`);
    record("Q-04", bn80 === String(exp80Bn) && h80 === `${exp80Pct}%` && bn90 === String(exp90Bn) && h90 === `${exp90Pct}%`, `80=${bn80}/${h80}, 90=${bn90}/${h90}`);

    await page.locator('[data-legend-line="CNC"]').click();
    const cCncOnly = await page.getByTestId("kpi-total").textContent();
    await page.locator('[data-legend-line="CNC"]').click();

    await page.locator('[data-plant-bar="Suzhou-Fab1"]').click();
    const cSuzhou = await page.getByTestId("kpi-total").textContent();
    const dimOpacity = await page.locator('[data-plant-bar="Monterrey-Bay5"]').evaluate((el) => getComputedStyle(el).opacity);
    await page.locator('[data-legend-line="CNC"]').click();
    const cBoth = await page.getByTestId("kpi-total").textContent();
    await page.screenshot({ path: path.join(ssDir, "02_cross_filtered.png"), fullPage: false });

    const [csvDl] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("export-csv-btn").click(),
    ]);
    const csvBuf = fs.readFileSync(await csvDl.path());
    const hasBom = csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf;
    const csvLines = csvBuf.toString("utf-8").replace(/^\uFEFF/, "").trim().split("\n");
    const csvHeader = csvLines[0];
    const expectedCsvRows = rawRuns
      .filter((r) => r.plant === "Suzhou-Fab1" && r.lineType === "CNC")
      .sort((a, b) => {
        const ba = a.utilizationPct > 85 ? 1 : 0;
        const bb = b.utilizationPct > 85 ? 1 : 0;
        if (ba !== bb) return bb - ba;
        return b.utilizationPct - a.utilizationPct;
      });
    const actualDataLines = csvLines.slice(1);
    const csvRowsExact =
      csvHeader === "shift_id,plant,line_type,planned_hours,utilization_pct,oee_pct,is_bottleneck,week_bucket,balance_status" &&
      actualDataLines.length === expectedCsvRows.length &&
      expectedCsvRows.every((r, idx) => {
        const expectedLine = [
          r.id,
          r.plant,
          r.lineType,
          r.plannedHours,
          r.utilizationPct.toFixed(1),
          r.oeePct.toFixed(1),
          r.utilizationPct > 85 ? "BOTTLENECK" : "HEALTHY",
          r.weekBucket,
          r.balanceStatus,
        ].join(",");
        return actualDataLines[idx].trim() === expectedLine;
      });
    const csvMsg = await page.getByTestId("csv-status").textContent();

    await page.getByTestId("clear-cross-filter").click();
    const clearedTotal = await page.getByTestId("kpi-total").textContent();

    record("F-04", cSuzhou === "24", `suzhou=${cSuzhou}`);
    record("V-08", Number(dimOpacity) < 1, `dimOpacity=${dimOpacity}`);
    record("F-05", cCncOnly === "40" && cBoth === "8", `CNC=${cCncOnly}, Both=${cBoth}`);
    record("Q-05", cCncOnly === "40" && cSuzhou === "24", `CNC=${cCncOnly}, Suzhou=${cSuzhou}`);
    record("Q-06", cBoth === "8", `Suzhou+CNC=${cBoth}`);
    record("F-14", hasBom && csvRowsExact && Boolean(csvMsg && csvMsg.includes("8 条")), `bom=${hasBom}, rows=${actualDataLines.length}, exactMatch=${csvRowsExact}`);
    record("Q-07", hasBom && csvRowsExact, `bom=${hasBom}, rows=${actualDataLines.length}, exactMatch=${csvRowsExact}`);
    record("F-06", clearedTotal === "120", `cleared=${clearedTotal}`);

    await page.getByTestId("step-tick-btn").click();
    const tickTxt = await page.getByTestId("tick-badge").textContent();
    await page.getByTestId("autoplay-btn").click();
    const playTxt = await page.getByTestId("autoplay-btn").textContent();
    await page.getByTestId("autoplay-btn").click();
    record("F-11", Boolean(tickTxt && tickTxt.includes("Tick #1")), `tick=${tickTxt}`);
    record("F-12", Boolean(playTxt && playTxt.includes("暂停自动回放")), `play=${playTxt}`);

    const firstId = await page.locator("tr[data-shift-row]").first().getAttribute("data-shift-row");
    await page.locator("tr[data-shift-row]").first().click();
    const dialogVis = await page.locator('[role="dialog"][aria-modal="true"]').isVisible();
    const curveCircles = await page.locator('[data-testid="drawer-curve-svg"] circle').count();
    await page.click('button[data-status-btn="Balanced"]');
    await page.screenshot({ path: path.join(ssDir, "03_shift_drawer.png"), fullPage: false });
    const rowStatus = await page.locator(`[data-row-status="${firstId}"]`).textContent();
    await page.keyboard.press("Escape");
    const escClosed = (await page.locator('[role="dialog"]').count()) === 0;
    await page.locator("tr[data-shift-row]").first().click();
    await page.getByTestId("drawer-close-btn").click();
    const btnClosed = (await page.locator('[role="dialog"]').count()) === 0;
    await page.locator("tr[data-shift-row]").first().click();
    await page.mouse.click(20, 200);
    const bgClosed = (await page.locator('[role="dialog"]').count()) === 0;

    record("F-08", dialogVis, `dialogVis=${dialogVis}`);
    record("V-09", curveCircles === 12, `curveCircles=${curveCircles}`);
    record("F-09", rowStatus === "Balanced", `rowStatus=${rowStatus}`);
    record("F-10", escClosed && btnClosed && bgClosed, `esc=${escClosed}, btn=${btnClosed}, bg=${bgClosed}`);

    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobPage = await mobCtx.newPage();
    mobPage.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
    mobPage.on("pageerror", (err) => pageErrors.push(String(err)));
    await mobPage.goto(baseUrl, { waitUntil: "networkidle" });
    await mobPage.waitForSelector('[data-testid="kpi-total"]');
    const mobM = await mobPage.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    await mobPage.screenshot({ path: path.join(ssDir, "04_dashboard_mobile_390.png"), fullPage: false });

    record("V-11", mobM.sw <= mobM.iw, `mobScrollW=${mobM.sw}/${mobM.iw}`);
    record("Q-08", deskM.scrollW <= deskM.innerW && mobM.sw <= mobM.iw, `desk=${deskM.innerW}, mob=${mobM.iw}`);
    record("Q-01", consoleErrors.length === 0 && pageErrors.length === 0, `consoleErr=${consoleErrors.length}, pageErr=${pageErrors.length}`);

    await mobCtx.close();
    await ctx.close();
  } finally {
    if (browser) await browser.close();
    try {
      process.kill(-previewProc.pid);
    } catch {}
  }

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.length - passed;
  console.log(JSON.stringify({ benchmark: "B1-11188 ForgeFlow Capacity Dashboard", total: results.length, passed, failed, results }, null, 2));
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

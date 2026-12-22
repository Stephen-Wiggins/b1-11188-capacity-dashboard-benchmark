# 验收 Rubric（#11188 ForgeFlow 产能利用率看板 · 36 项二元判定条款）

每条均为 **是 / 否** 二元判定，由 `node 04_rubric/evaluate.mjs` 在 headless Chromium 中真实运行校验，零硬编码 `true` 断言，全部周次/KPI/阈值指标均直接从 `02_assets/data/capacity_runs.json` 独立聚合。

## 一、视觉效果 Visual (V-01 ~ V-12)
- **V-01**：深海控台顶栏 `rgb(9, 19, 34)` 渲染正确。
- **V-02**：初始全量 KPI 正确渲染（`total=120`）。
- **V-03**：Chart A 周度柱数 `>= 8` 且全量 12 周标签、柱高（>0/0）与 `(healthy, bottleneck)` 逐周与原始 JSON 精确一致。
- **V-04**：Chart B 渲染 5 座工厂堆叠横向柱图。
- **V-05**：Chart C 渲染 3 种工艺线圆环扇区。
- **V-06**：Chart D 深色底拓扑图渲染 5 条厂区连线。
- **V-07**：明细表渲染「稳态均衡 / 过载瓶颈」胶囊徽章。
- **V-08**：交叉过滤选中单一厂区时，其余厂区条形暗化（`opacity < 1`）。
- **V-09**：班次详情抽屉 SVG 曲线渲染 12 个连续采样点。
- **V-10**：桌面端 `1440×900` 零横向溢出。
- **V-11**：移动端 `390×844` 零横向溢出。
- **V-12**：DOM `getComputedStyle` WCAG 2.1 对比度实测顶栏与瓶颈徽章均 `>= 4.5:1`。

## 二、功能交互 Functional (F-01 ~ F-14)
- **F-01**：时间窗 `7D` 下 KPI、四图（含周图 `7D` 逐周标签及 `(healthy, bottleneck)` 独立核对）与明细表完全同步联动，并校验 `30D` 与 `90D`。
- **F-02**：厂区下拉选中 `Osaka-Bay4` 后过滤至 `24`。
- **F-03**：工艺线 Chip 选中 `Assembly` 后过滤至 `40`。
- **F-04**：点击 Chart B 厂区 `Suzhou-Fab1` 交叉过滤至 `24`。
- **F-05**：点击 Chart C `CNC` 图例单选过滤至 `40`，与 `Suzhou-Fab1` 叠加组合至 `8`。
- **F-06**：清除交叉过滤后恢复 `120`。
- **F-07**：悬停 Chart A 周柱条展示当周稳态与过载提示文本。
- **F-08**：点击班次行打开详情抽屉 `role="dialog"`。
- **F-09**：抽屉内点击切换至 `Balanced` 并同步更新列表行。
- **F-10**：详情抽屉支持 `Esc`、关闭按钮及遮罩点击三路关闭。
- **F-11**：单步巡检递增 `Tick #1`。
- **F-12**：开启自动回放切换按钮文案为「暂停自动回放」。
- **F-13**：滑动瓶颈阈值至 `80%` 与 `90%` 动态重算过载班次数。
- **F-14**：交叉过滤（8 条）点击导出 CSV 触发真实下载且包含 UTF-8 BOM 与精确 8 条数据行。

## 三、定量结果 Quantitative (Q-01 ~ Q-10)
- **Q-01**：全流程零 `console.error` 与 `pageerror`。
- **Q-02**：基线 KPI 与原始 JSON 统计完全一致。
- **Q-03**：`7D` 与 `30D` 计数与原始 JSON 严格一致。
- **Q-04**：阈值 `80%` 与 `90%` 下瓶颈数与稳态率精确匹配。
- **Q-05**：单选 `CNC=40` 与 `Suzhou-Fab1=24` 计数精确匹配。
- **Q-06**：组合交叉过滤（`Suzhou-Fab1 + CNC`）精准等于 `8`。
- **Q-07**：下载 CSV 实测含 `0xEF 0xBB 0xBF` BOM 且数据行等于 `8`。
- **Q-08**：桌面端与移动端宽度零溢出。
- **Q-09**：显式执行 `npm run typecheck && npm run build` 退出码 `0` 且 `dist/index.html` 存在。
- **Q-10**：`02_assets/data/capacity_runs.json` 与 `03_reference_solution/src/data/capacity_runs.json` SHA-256 一致。

# 需求-源码-Rubric 追溯矩阵（#11188 ForgeFlow MES Capacity）

| 演进轮次 | 需求要点 | 实现位置 (`03_reference_solution`) | 校验条款 (`04_rubric/evaluate.mjs`) |
| :--- | :--- | :--- | :--- |
| Turn 1 | 深海控台、OEE 4 指标、4 张纯 SVG 视图 | `src/App.tsx`, `src/styles.css` | `V-01`~`V-06`, `Q-02` |
| Turn 2 | 多维筛选、阈值滑块重算、双向交叉过滤、抽屉 3 路关闭及状态流转 | `src/App.tsx`, `src/telemetry.ts` | `V-07`~`V-09`, `F-01`~`F-10`, `F-13`, `Q-03`~`Q-06` |
| Turn 3 | 步进回放、UTF-8 BOM CSV 下载实核、WCAG 对比度、窄屏适配 | `src/App.tsx`, `src/telemetry.ts` | `V-10`~`V-12`, `F-11`, `F-12`, `F-14`, `Q-01`, `Q-07`~`Q-10` |

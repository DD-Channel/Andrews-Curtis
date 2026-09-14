# ACC（Andrews–Curtis）计算搜索方法：工程可行算法与现有代码

> Generated 2026-09-14 · updated 2026-09-14 · depth: standard · ~33 sources · location: solvers/SEARCH_METHODS.md

## Executive summary

- **真正打通过的工程路线只有三条**：① 带磁盘哈希的 BFS/盲搜（Havas–Ramsay ACME、Bowman–McCaul）；② 长度优先 greedy + 宏动作/超步（Shehper `ac_solver`、Caltech ACSolverX）；③ 一阶逻辑编码 + Prover9 ATP（Lisitsa 线）[1][2][5][11][15]。
- **遗传算法已被 BFS 反超**；fitness landscape 研究（Swan et al. 2012）解释了为何元启发式在 ACC 上表现不佳——存在局部极小/平台，长度不是平滑适应度 [2][3]。
- **RL（PPO）不严格优于 greedy**，但能解部分 greedy 难题；Two-Hump/ACSolverX（ICML 2026）用 **substitution supermoves** 把探索效率提升约 **1600×**，在 MS-1190 上解出 **610/1190**（旧 RL 基线 457）[7][11][12]。
- **分支因子是 3n²**（秩 n）；n=2、深度 20 时序列数约 **10²¹**，且 Bridson/Lishak 证明简化长度下界可超指数——完整搜索不可行，必须靠启发式/宏动作/分类器 [5][9][10]。
- **可直接复用的代码**：官方 SAIR verifier；`pip install ac_solver`（greedy/BFS/PPO）；**Math-AI-Caltech/ACSolverX**（MIT，含 AC-19/AC-1M 数据与 610-solve checkpoint）；**HkHk2Prod/AlphaAC**（MIT，PUCT/AlphaZero 风格）；历史 **ACME**（UQ ANSI C）与 **KellyJDavis/Andrews-Curtis**（C++/MPI）[13][14][16][17][18]。
- **没有公开 SAT/SMT 编码，也没有 Lean/Coq 形式化 ACC 证书**（SAIR Proof Track 的 `AC.lean` 是命题定义，不是求解器）；形式化方法文献集中在 FOL+Prover9 [8][19]。
- **Discovery 赛道启示**：优先实现与 SAIR `ac-r2-v1`/`sac-r8-v1` 对齐的高速回放核 + greedy/supermove 搜索；用 ACSolverX 的超步与 beam recipe 作主引擎，ATP 作长路径兜底，BFS 只做短证书确认 [6][12][13][15]。
- **“模型找门户、精确搜索收尾”有跨领域先例但尚非 ACC 已证结论**：ACSolverX 证明 learned policy 能发现 greedy 会拒绝的增长路径，kSubS/PHS 证明 learned policy/subgoal 可与经典搜索组合；然而现有 ACC 论文没有报告逐状态的精确剩余距离，也没有证明门户后的化简唯一或全局最短 [12][31][32]。

## Background & scope

问题：把平凡群的平衡表示经 AC 变换（求逆、右乘另一关系、共轭）化到标准形；Stable AC 另允许增删孤立生成元–关系对。本报告调研 **1974–2026 年可计算搜索方法**，聚焦工程可实现算法与可复用代码/数据，服务 SAIR ACC Discovery 赛道（截止 2026-11-30）。假设：读者需要选型并落地，而非纯理论综述。

---

## 1. 问题形态与复杂度障碍

| 要素 | 事实 | 来源 |
|---|---|---|
| 原始陈述 | Andrews & Curtis, Proc. AMS 16 (1965)；1966 卫星猜想中 Conjecture 3（循环置换即可）已由 Ivanov 2016 证明 | [1][4] |
| 秩 n 动作数 | **3n²** 条基本 AC-move | [5][12] |
| 深度 k 序列数 | \((3n^2)^k\)；n=2,k=20 ≈ **10²¹** | [5] |
| 简化长度下界 | Bridson 2015（秩 ≥4）、Lishak 2017：**超指数** | [9][10] |
| 潜在反例操作定义 | 未知 AC 等价于标准形，且**无任何一步基本变换能降低总关系长度**（局部极小） | [6] |
| 反例商群策略 | 可解群（Myasnikov）与有限群（BLM）情形 ACC 成立 → 有限/可解商**不能**作反例见证 | [4] |

**工程含义**：不能假设路径短；greedy 依赖「能降长度的步」，而潜在反例恰在平台/局部极小上。SAIR 官方训练证书长度中位 26、最大 159，但 ATP 曾找到 **>8000 步** 的 MS 平凡化（一例约 **74 天**）[15]。

---

## 2. 经典计算方法（1999–2006）

### 2.1 遗传算法（Miasnikov 1999）

- 首个重大计算突破：解出长期悬而未决的 **AK(2)=⟨x,y|x²=y³, xyx=yxy⟩** [2][6]。
- 非确定性 GA 在总长 ≤12 的已知平衡平凡表示上验证了 ACC [2]。

### 2.2 穷举流水线 + 过滤器（Miasnikov–Myasnikov 2001/2003）

证明：**任意 2 生成元、总关系长 ≤12 的平衡平凡表示都 AC 可平凡化**。流水线：

1. 枚举约 **6×10⁶** 候选
2. 交换化过滤 → ~10⁶
3. Whitehead 本原性过滤 → 122,240
4. 循环置换去重 → 1,648
5. Todd–Coxeter 判有限/阶 → **1,632**
6. GA 求证书 [6]

经典工具箱：**Whitehead 自动机**、**Todd–Coxeter**、**Sims 交换化不变量**、Magnus 包例程 [6]。

### 2.3 BFS 取代 GA（Havas–Ramsay ACME, 2003）

- 在 AC 等价类树上做 **BFS**，证明比 GA 更优，且可给出（有时可证）**最短**证书 [1][2]。
- 推进到 **长度 13**：每个 2 生成元平衡平凡表示要么可平凡化，要么 AC 等价于唯一最小潜在反例 **AK(3)=⟨x,y|x³=y⁴, xyx=yxy⟩** [1][3]。
- ACME：ANSI C，UQ 仍提供 ~29K tarball [17]。

### 2.4 磁盘哈希并行 BFS（Bowman–McCaul 2006）

用 **磁盘哈希表 + 并行** 扩大可搜规模；2026 年 JAR 综述仍将其视为工程可行路径 [3]。

### 2.5 适应度地形（Swan et al. 2012）

对若干表示度量 fitness landscape，结论：**带二级存储的 BFS 仍是当时最成功方法**；GA/元启发式劣势来自地形本身的多峰/平台结构，而非算力不足 [3]。

---

## 3. 现代搜索与 RL（2024–2026）

### 3.1 AC-Solver / Shehper–Fagan–Gukov 线

论文：*What Makes Math Problems Hard for Reinforcement Learning: A Case Study*（arXiv:2408.15332，MPIM-Bonn）[5][11]。

| 组件 | 内容 |
|---|---|
| 环境 | 稀疏奖励、可控 horizon、实例复杂度可调、单步极便宜 |
| 基线 | **greedy**（显著优于 BFS）、**BFS**、**PPO** |
| 结论 | PPO 优于 BFS、可解部分 greedy 难题，但**不严格支配 greedy** |
| 数学产出 | AK(n) 中除两个外均可长度归约；MS 三个无穷子族 AC 可平凡化；两例经典搜索失败后由 RL 解出 |
| 发行 | `pip install ac_solver`；`greedy_search` / `bfs` / `PPO` [11] |

### 3.2 Two-Hump / ACSolverX（ICML 2026）— 当前公开 RL SOTA

障碍：**双峰难度**——实例要么 greedy 一碰就碎，要么当前方法完全摸不到，缺少训练所需的「难但可解」中间态 [12]。

三项领域干预 [12][13]：

1. **Substitution supermoves**（把关系当循环环，复合 AC1+AC2+AC3）— 相对 elementary-greedy 约 **1600×** 探索效率（原 1M 节点题 → **614 节点**）
2. **对称感知 Dual-Ring Transformer** + PPO
3. **对抗生成难但可解数据**

结果与资源：

| 项 | 数值 |
|---|---|
| MS-1190 验证 | **610/1190**（旧 RL 457） |
| 数据 | **AC-19**（125,192 条，长 ≤19）；**AC-1M**（1,136,154 条，长 ≤30） |
| 推理 recipe | hybrid beam：B=16,384，T≤150，Gumbel 噪声 |
| 平均解 | 12.4 个 substitution 步 → **135.0** 基本 AC-moves（放大 ~8.7×，以共轭为主） |
| 代码 | `Math-AI-Caltech/ACSolverX`（MIT）[12] |

**完整性**：Ivanov (2018, PAMS) 证明若 ACC 成立，**substitution 足以实现全部 AC 变换**——超步不是启发式阉割 [12]。

### 3.3 非神经分类器 + ATP（Fairbank–Lisitsa–Vernitski, JAR 2026）

- 概率自动机分类器预筛「有希望的等价起点」，再交给 Prover9 [15]。
- 组合效果**实例相关**：有时明显增益，有时纯 ATP 已足够——无单一方法统治全谱 [15]。

### 3.4 Learned portal / subgoal + exact suffix：文献支持与证据缺口

我们提出的分解是：先由 ACSolverX 找到包含关键关系子交互的参考解或中间态，再由证书化搜索到达一个门户，最后用目标侧精确 BFS 给出最短原子后缀。文献支持其中的**算法模式**，但不支持把“后半段确定且最短”直接当作 ACC 事实。

**ACC 内部证据。** Two-Hump 论文明确观察到 PPO 的 learned value 能识别 greedy 长度规则会拒绝的增长绕路；用 policy log-probability 引导的 beam（`B=16,384, T≤150`，Gumbel 探索）保持 610 个 solve，并把平均 substitution 路径从 13.77 降到 12.39。论文的 hybrid beam 实际**不使用 value head**，只以累计 action log-probability评分，删除 noop，并在层内和全局去重 [12]。这支持“模型最有价值的是跨过非局部交互障碍”，但论文并未把路径拆成 interaction prefix 与 monotone suffix。

原子路径统计也提示不能过早假设简单尾段：610 个解平均 12.4 个 substitution 展开成 135.0 个原子 AC move；71% 是共轭。困难样例可达 80 个 substitution / 1,080 个原子 move，其中 871 次共轭。公开表只给整条路径汇总，没有给每个中间态到目标的精确距离 [12]。

**跨领域先例。** kSubS 把 learned subgoal generator 接入 best-first search，在 Rubik、Sokoban 和不等式证明上构造高层 subgoal graph；其关键要求是子目标既更接近目标又可由低层策略到达 [31]。Policy-Guided Heuristic Search（PHS）则把 policy 与 heuristic 合入带理论 search-loss 保证的树搜索；保证依赖搜索框架，不意味着 learned heuristic 可采纳或路径最短 [32]。这些工作支持 portal/corridor 设计，但其结论不能直接移植成 ACC 可达性或最短性定理。

**ACC 邻近搜索。** Panteleev–Ushakov 的 ACM-move 工作通过更强宏动作及对自由群自同构取商改善搜索空间的度量性质，但仍未平凡化 `AK(n), n>2` [33]。这说明扩大等价类/引入宏动作可以改善搜索，却不能保证出现一个小半径的目标吸引域。

**正确性边界。** 对中间态 `G`，只有完整无剪枝 BFS 首次命中目标，才能声称 `G→T` 在选定原子 move 图中最短。“循环约化看起来唯一”只给出一条确定 witness，不排除混合乘法/共轭的更短后缀。若前向搜索仅命中 `canonical(G)`，还必须为旋转、逆词和关系子交换构造官方 move witness，不能直接拼接 ordered-state 后缀。

**最小验证实验。** 在改变主求解器前，应对发布 checkpoint 已解轨迹做以下审计：

1. 从 `610model/1000` 重放一组成功 substitution 路径，逐步保存实际状态；
2. 将每个宏步提升为官方原子 witness，并剔除 padding/noop/状态语义不一致的轨迹；
3. 从目标构造深度 6、7、8 的精确 ordered-state BFS 球，记录每条轨迹首次进入球的位置；
4. 记录进入前后的总长度、最大词长、替换关系子、边界消去数和原子后缀长度；
5. 与“只从原始初态搜索”和“命中 3–5 个稀疏 portal 的多目标搜索”在相同节点预算下比较覆盖率；
6. portal 后缀仅在精确 BFS 完整覆盖时标为 shortest，其余只标为 verified suffix。

判定门槛建议为：在 held-out 的已解 unclassified/MS 轨迹中，至少多数轨迹能在总宏步的前 70% 内进入深度 ≤8 的精确目标球，且 portal-guided Rust 搜索在相同节点预算下显著提高命中率；否则 portal 只适合作为附加 beam 配额，而不应取代 policy-guided full-path search。

### 3.5 ACSolverX 训练成本与自行训练边界

论文给出可复现成本：单张 AMD Instinct MI210（64 GiB HBM）完成 250M environment interactions 约 11 小时；每种实验训练 5 个 seed，即约 55 MI210 GPU-hours。配置为 2,380 个并行环境、horizon 96、每 rollout 3 个 PPO epoch 和 8 个 minibatch [12]。此外，AC-19 枚举约 20,000 CPU-hours，AC-1M 生成约 2,900 CPU-hours，generator-solver 训练约 36 小时；这些数据生成成本不能混同于单次 PPO 训练成本。

当前发布 `610model/1000` 约对应 `2,380×96×1,000≈228.5M` interactions，与论文 250M 量级一致。仓库脚本的 `TOTAL_TIMESTEPS=1e9` 是更长的配置上限，不表示发布模型已经训练 1B steps。当前 checkpoint 参数能恢复，但 `solve_data` 为 157,217 行，而当前 `AC19_extended.txt` 为 156,762 行；继续训练前必须明确数据版本和恢复哪些状态，不能无检查地恢复 optimizer/采样统计。

对 8 GiB RTX 4060，模型参数（约 13.8 万）不是主要限制，2,380 环境的 rollout、动作 logits、激活和 PPO 反传才是。合理路线是先用 128–512 环境、10–25M interactions 做吞吐/学习曲线试验，优先微调发布模型或训练 portal/value 辅助头；只有 held-out portal 命中率改善后再扩到 100–250M。论文没有提供 RTX 4060 时间，任何“几小时/几天”数字都应标为本机基准外推而非文献事实。

---

## 4. 逻辑 / ATP 路线（非 SAT）

| 要点 | 内容 |
|---|---|
| 编码 | Lisitsa：AC 变换 → 项重写系统 **ACT** → 一阶逻辑（蕴含/等式 × ground/non-ground） |
| 归约正确性 | JAR 2026：\(I_{ACT} \vdash R(t_1,t_2)\to R(t_3,t_4)\) **iff** 两表示 AC 等价 [8] |
| 证明器 | **Prover9 / ProverX** 为主；E、Vampire 在此类问题上不如 [8] |
| 产出 | 可达 >8000 步简化；MS 一例约 74 天 [8][15] |
| 工件 | Zenodo **10.5281/zenodo.1248986**（ICMS 2018） |
| SAT/SMT | **未发现**公开 AC-move SAT/SMT 编码 [19] |
| Lean/Coq | 学术检索**未发现** ACC 求解级形式化；SAIR `AC.lean` 仅定义命题供 Proof Track [19][13] |

**工程判断**：ATP 适合「greedy/BFS 够不着但路径极长」的兜底；不适合 Discovery 赛道逐题抢最短（单题可到周级）。

---

## 5. 可复用代码与数据对照

| 资源 | 语言/许可 | 能力 | Discovery 可用性 |
|---|---|---|---|
| **SAIRcompetition/Andrews-Curtis** | Python / Apache-2.0 | 官方 10,115 题、424 训练证书、回放 verifier、`ac-r2-v1`/`sac-r8-v1` | **必须**对齐的金标准 |
| **shehper/AC-Solver** | Python / 开源 + PyPI | greedy、BFS、PPO、AC 环境 | 主基线；动作需映射到 SAIR move id |
| **Math-AI-Caltech/ACSolverX** | MIT / CC-BY 数据 | supermoves、Dual-Ring PPO、AC-19/AC-1M、610 checkpoint | **最值得先接**的现代栈 |
| **HkHk2Prod/AlphaAC** | MIT | 3n² 目录、独立 JSON 证书校验、BFS/ID/greedy/PUCT/PPO、AK/MS 枚举 | 完整自研栈；HF 数据桶 **401 私有** |
| **ACME**（Havas–Ramsay） | ANSI C（页未标许可） | 经典 BFS 枚举 | 历史基线，可对照最短性 |
| **KellyJDavis/Andrews-Curtis** | C++/MPI / MIT (2014) | 集群并行 move enumerator，打印完整证明 | 大规模并行 BFS 参考 |
| **NullLabTests/Andrews-Curtis** | Python / 无许可 | beam/novelty/双向，AK(3) 33M+ 状态未降到 <13 | 社区实验；许可不明慎用 |
| **joe-carr-data/ac-certificates** | Zenodo + GitHub | 长度 14 前沿的机器可检证书 + 依赖极少的 verifier | 证书格式与硬实例先验 |
| **gap-packages/kbmag** | C+GAP / GPL-2.0 | Knuth–Bendix / 自动群正规形 | **不实现 AC-move**；仅词问题基建 |
| Amey-Thakur SAIR companion | Python / CC-BY-4.0 | 五动作 + replay + best-first | 教学向基线；AK(3) 60k 节点未解 |
| Caltech SURF Avi161/* | slides | Stable AC 启发式展示 | **无可复用求解器** |

**负结果**：无专用 GAP/Magma ACC 包；无 CAS 插件级求解器 [20]。

---

## 6. 方法对比（工程选型）

| 方法 | 短证书质量 | 硬实例覆盖 | 实现成本 | 算力 | 代表 |
|---|---|---|---|---|---|
| 磁盘 BFS | **可证最短**（短程） | 长度 13 边界；深了就爆 | 中 | 高内存/磁盘 | ACME, Bowman–McCaul |
| Greedy（长度优先） | 好 | 双峰中的「简单峰」 | **低** | 低 | ac_solver |
| Supermove greedy / beam | 好；探索效率 ~1600× | 明显扩大可解集 | 中 | 中 | ACSolverX |
| PPO / AlphaZero 式 | 路径可更短 | 解部分 greedy 难题 | **高**（训练） | GPU | ACSolverX, AlphaAC |
| FOL + Prover9 | 常很长（10³–10⁴ 步） | **唯一摸到极长路径** | 中 | **极高**（天–周） | Lisitsa 线 |
| GA / SA | 劣于 BFS | 差 | 中 | 中 | Miasnikov 1999；已过时 |
| SAT/SMT / MITM / A* | — | **文献空白** | ? | ? | 未发现大规模 ACC 应用 |

---

## 7. 对 SAIR Discovery 赛道的具体建议

1. **金标准对齐**：以官方 `manifest.json` + verifier 为唯一真值；自研核必须 100% 重放 424 训练证书。
2. **主动作空间**：实现 elementary 14-move（AC）与 257-move（Stable）之外，优先加 **substitution/supermove 宏动作**，再编译回 SAIR move id 序列（ACSolverX 平均 12.4 宏步 → 135 基本步）。
3. **主搜索**：长度惩罚 greedy + beam（参考 B=16k / T=150 recipe），而不是裸 BFS。
4. **数据**：用 AC-19/AC-1M 与官方 424 训练做策略训练/启发式拟合；**先检查与 10,115 计分实例的重叠**再决定是否「白捡」。
5. **Stable AC**：凡有 AC 证书即生成 `[path...,16,15]` 抢 Stable 分；再单独搜更短空表示路径。
6. **ATP 仅作侧翼**：对 beam 超时的 open MS 题挂 Prover9 长作业；证书需转成 move 序列供 SAIR verifier 回放。
7. **硬实例先验**：AK(3)、length-14 MS 残留、Carreras bottleneck（MS(3,yx²y)→AK(3) 距离恰为 19；MS(2) 类路径峰值长度 ≥27）可用于 beam 宽度与超时设置。

---

## Open questions

- Zhang et al. NeurIPS 2025 MATH-AI（Lean + LLM 引理 + RL，OpenReview lt3Lpa4d2d）正文被验证码挡住，管线细节未核实。
- Bridson arXiv:1504.04187 与 Lishak 原文未直接取回全文，超指数下界常数未精确录入。
- 是否有人对 ACC 做过 **A\*/IDA\* 可采纳启发** 或 **双向/MITM** 的系统实验——现有文献仅有 NullLab 社区双向尝试（AK(3) 失败）。
- AlphaAC 的 HuggingFace 数据桶何时公开；能否用 `candidates.py` 本地重建小目录。
- SAIR 10,115 与 AC-19/AC-1M / MS-1190 open 550 的实例重叠率尚未计算。
- ACME 许可未在主页标明，再分发前需确认。

## Sources

[1] Wikipedia — Andrews–Curtis conjecture — https://en.wikipedia.org/wiki/Andrews%E2%80%93Curtis_conjecture (accessed 2026-09-14)
[2] Havas & Ramsay — BFS outperforms GA for ACC — https://www.worldscientific.com/doi/abs/10.1142/S0218196703001365 (IJAC 2003)
[3] Swan, Ochoa, Kendall & Edjvet — Fitness landscapes for ACC — https://api.crossref.org/works/10.1142/S0218196711006753 (IJAC 2012)
[4] Ivanov — Cyclic Andrews–Curtis — https://arxiv.org/html/1606.08196v1 (2016)
[5] Shehper et al. — AC environment, greedy vs BFS vs PPO — https://arxiv.org/abs/2408.15332 (2024/2025)
[6] Miasnikov & Myasnikov — GA + length ≤12 classification — https://arxiv.org/html/math/0304305v1 (2003)
[7] Fagan — Two-hump / RL lessons — https://api.crossref.org/works/10.1142/s3082883x26400035 (2026)
[8] Fairbank, Lisitsa & Vernitski — ACT soundness, Prover9 — https://link.springer.com/article/10.1007/s10817-026-09759-8 (JAR 2026)
[9] Bridson — Large lower bounds on AC trivialisations — https://arxiv.org/abs/1504.04187 (2015)
[10] Lisitsa — ACT → FOL, ICMS 2018 — https://link.springer.com/chapter/10.1007/978-3-319-96418-8_41 (2018)
[11] shehper/AC-Solver — https://github.com/shehper/AC-Solver (accessed 2026-09-14)
[12] Fagan et al. — Two-Hump ICML 2026 — https://arxiv.org/abs/2606.21611 (2026)
[13] Math-AI-Caltech/ACSolverX — https://github.com/Math-AI-Caltech/ACSolverX (accessed 2026-09-14)
[14] SAIRcompetition/Andrews-Curtis — https://github.com/SAIRcompetition/Andrews-Curtis (2026-09-11)
[15] Fairbank–Lisitsa–Vernitski JAR 2026 open access full text — https://link.springer.com/article/10.1007/s10817-026-09759-8 (2026-07-08)
[16] HkHk2Prod/AlphaAC — https://github.com/HkHk2Prod/AlphaAC (accessed 2026-09-14)
[17] Havas — ACME software page — http://staff.itee.uq.edu.au/havas/ACME/ (accessed 2026-09-14)
[18] KellyJDavis/Andrews-Curtis — https://github.com/KellyJDavis/Andrews-Curtis (2014)
[19] GitHub search — Andrews-Curtis SAT — https://github.com/search?q=Andrews-Curtis+SAT&type=repositories (2026-09-14, negative)
[20] GitHub API search — Andrews-Curtis conjecture repos — https://api.github.com/search/repositories?q=Andrews-Curtis+conjecture (2026-09-14)
[21] Lisitsa — Miller–Schupp ATP trivializations — https://www.sciencedirect.com/science/article/pii/S2666657X2400034X (2024)
[22] Carreras — Length-14 machine-checkable certificates — https://arxiv.org/abs/2607.23611 (2026-07-26)
[23] Lackenby — Thickenable stable ACC — https://arxiv.org/abs/2606.06122 (2026-06-04)
[24] gap-packages/kbmag — https://github.com/gap-packages/kbmag (accessed 2026-09-14)
[25] NullLabTests/Andrews-Curtis — https://github.com/NullLabTests/Andrews-Curtis (2026-07)
[26] Amey-Thakur/SAIR-ANDREWS-CURTIS-CHALLENGE — https://github.com/Amey-Thakur/SAIR-ANDREWS-CURTIS-CHALLENGE (2026-09)
[27] Avi161/stable-andrews-curtis — https://github.com/Avi161/stable-andrews-curtis (2026-08)
[28] Lisitsa ICMS Zenodo artifacts — https://doi.org/10.5281/zenodo.1248986 (2018)
[29] Zhang et al. Lean+LLM+RL ACC (citation only) — https://openreview.net/forum?id=lt3Lpa4d2d (2025, body blocked)
[30] Borovik–Khukhro–Myasnikov — AC graphs — https://api.crossref.org/works/10.1142/S0218196703001468 (IJAC 2003)
[31] Czechowski et al. — Subgoal Search for Complex Reasoning Tasks (kSubS) — https://proceedings.neurips.cc/paper/2021/hash/05d8cccb5f47e5072f0a05b5f514941a-Abstract.html (NeurIPS 2021)
[32] Orseau & Lelis — Policy-Guided Heuristic Search with Guarantees — https://ojs.aaai.org/index.php/AAAI/article/view/17469 (AAAI 2021)
[33] Panteleev & Ushakov — Conjugacy search problem and the Andrews–Curtis conjecture — https://arxiv.org/abs/1609.00325 (2016)

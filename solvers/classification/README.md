# ACC 题目族分类（acms-v3）

本目录把“文献中的参数化题族”和“仅由长度等可观测特征得到的分桶”分开。
分类单位是 **presentation**：`ac-NNNNN` 与 `sac-NNNNN` 共享同一个初始表示，
因此 20,230 道 challenge 只列 10,115 行。

## 文献中常见的分类

以下公式采用 `[u,v] = u v u^-1 v^-1`；等式在程序中写成等于单位元的 relator。

| 类别 | 形式 | 本次是否识别 | 说明 |
|---|---|---:|---|
| Miller–Schupp, MS | `<x,y \| x^-1 y^n x = y^(n+1), x = w>`，其中 `w` 对 `x` 的指数和为 0 | 是 | 用官方公开 MS-1190 的 `(n,w)` 逐项重建，不是形似猜测 |
| Akbulut–Kirby, AK | `<x,y \| x^n = y^(n+1), xyx = yxy>`，`n >= 2` | 是 | 在生成元交换/求逆、relator 交换/循环移位/求逆下匹配 |
| Gordon | `<x,y \| x=[x^m,y^n], y=[y^p,x^q]>` | 否 | 文献参数范围很宽，公开 manifest 又无来源标签；本轮不以一个有碰撞风险的句法枚举器强行归类 |
| Crowell–Fox 等经典个例/子族 | 例如 `<x,y \| x^-1 y x=y^2, y^-1 x y=x^2>` | 否（单独标签） | 可与 MS/Gordon 等描述发生重叠，适合作为别名而非互斥主类 |
| knot/trisection、presentation composition、复杂度构造 | 由拓扑图或已有 presentation 构造 | 否 | 从只含两个 relator 的公开数据一般不能可靠恢复构造来源 |

另一个正交维度是证明或计算范围。例如，二生成元、二 relator、总长度不超过 12
的平衡平凡群表示已被证明满足 ACC。它是“已证明的长度范围”，不是来源族。

## 对官方题库的结果

| 机器标签 | presentation 数 | AC challenge 数 | Stable AC challenge 数 |
|---|---:|---:|---:|
| `miller-schupp` | 733 | 733 | 733 |
| `akbulut-kirby` | 12 | 12 | 12 |
| `unclassified` | 9,370 | 9,370 | 9,370 |
| 合计 | 10,115 | 10,115 | 10,115 |

MS 的 733 道由冻结时 `open=550`、`uncertified=183` 构成；424 道
`certified` MS 是训练集，未进入正式计分池。AK 匹配按参数为：
`n=2: 3`、`n=3: 3`、`n=4: 1`、`n=5: 2`、`n=6: 1`、`n=7: 2`。
同一 `AK(n)` 出现多次，是因为官方只按 relator 的交换、循环移位和求逆去重，
而本分类器还把生成元交换/求逆纳入 AK 识别等价关系。

`unclassified` 的严格含义只是“未被当前 MS/AK 识别器命中”，不能解释为新题族、
随机生成题或潜在反例。公开包明确不含组织方内部 source records，故其余来源不能
仅凭 challenge 编号或表面相似性可靠恢复。

## Baumslag–Solitar 关系结构普查

`analyze_power_conjugacy.py` 对分类来源之外的一个正交句法特征进行普查。它识别

```text
b^-(n+1) a^-1 b^n a, n >= 1
```

及其关系子循环移位和整体求逆，但保留生成元方向：`x_by_y` 表示
`x^-1 y^n x = y^(n+1)`，`y_by_x` 表示交换 `x/y` 后的关系。然后按以下互斥结构分类：

| 结构标签 | presentation 数 | 含义 |
|---|---:|---|
| `miller-schupp-form` | 3,072 | 一个关系子为上述 BS 关系，另一个关系子满足相应稳定字母的指数和为 `±1` |
| `paired-bs` | 35 | 两个关系子分别为交换生成元方向的 BS 关系 |
| `none` | 7,008 | 两个关系子都不匹配本次模板 |

其中 `r0_only=640`、`r1_only=2,432`、双关系命中 `35`。与公开 MS-1190 元数据精确
重建所得的 733 个 Miller–Schupp presentation 交叉验证后，724 个属于
`miller-schupp-form`，9 个属于 `paired-bs`。

这里的 `miller-schupp-form` 只表示可以按 Miller–Schupp 公式改写的句法结构；只有
`published_ms=true` 才表示它与公开 MS-1190 的某一行精确对应。它不能证明其生成来源。

复现逐题 CSV 与汇总：

```sh
python3 solvers/classification/analyze_power_conjugacy.py \
  --csv solvers/classification/power-conjugacy-v1-presentations.csv \
  --summary solvers/classification/power-conjugacy-v1-summary.json
```

## 文献定理标签（literature-v1）

`classify_literature_families.py` 在上述结构分类之外，只加入能够由关系词精确判定的
充分条件。标签可以重叠，`proven_ac=true` 表示至少命中一条已实现的充分定理，并不
表示其余题目未知或不可平凡化。

| 机器判据 | 本题库命中数 | 文献结论 |
|---|---:|---|
| 总关系长 `<=12` | 6 | 该范围内全部二生成元平衡平凡群展示 AC-trivial |
| `MS(1,w)` | 154 | 对所有满足定义的 `w` AC-trivial |
| `MS(n,w*)`, `w*=y^-1xyx^-1` | 14 | 对所有 `n>=1` AC-trivial |
| `MS(2,w_k)`, `w_k=y^-k x^-1 yxy` | 7 | 对所有整数 `k` AC-trivial |
| `AK(2)` | 3 | AC-trivial；多行来自题库未取生成元对称商 |
| Romary–Zupan 的显式 `P(3,2;4/d)` 代表 | 0 | 两个参数分支均 AC-trivial；当前题库无精确句法命中 |

这些充分条件的并集覆盖 172 个 presentation。公开 MS-1190 的 733 个来源标签仍单独
保留，其中没有命中上述子族的行不能因此标为已证明 AC-trivial。`AK(n>=3)` 也只标记
题族与参数，不把长度缩减或 stable AC 结果写成非稳定 AC 平凡化。

复现：

```sh
python3 solvers/classification/classify_literature_families.py \
  --csv solvers/classification/literature-v1-presentations.csv \
  --summary solvers/classification/literature-v1-summary.json
```

当前不进行以下自动标签：

- `thickenable`：Lackenby 的定理覆盖结构性无穷类，但从关系词到展示复形可加厚性的
  判定不是本脚本的句法匹配；
- Bridson–Lishak：其复杂度下界构造不能作为当前题库行的来源猜测；
- 一般 R-link 来源：论文说明同一 R-link 可给出只在 `Q**` 类中确定的不同展示，脚本
  只匹配 Romary–Zupan Lemma 3.2 和 Lemma 4.1 写出的显式代表及生成元有符号置换。

定理来源：

- Miasnikov–Myasnikov, [Balanced presentations of the trivial group on two generators and the Andrews-Curtis conjecture](https://arxiv.org/abs/math/0304305)；
- Shehper et al., [What makes math problems hard for reinforcement learning: a case study](https://arxiv.org/abs/2408.15332)，Theorem C；
- Fernández, [Morse theory for group presentations](https://arxiv.org/abs/1912.00115)；
- Romary–Zupan, [A family of Andrews-Curtis trivializations via 4-manifold trisections](https://arxiv.org/abs/2304.03196)，Theorem 1.2、Lemmas 3.2/4.1；
- Lackenby, [The stable Andrews-Curtis conjecture and thickenable presentations of the trivial group](https://arxiv.org/abs/2606.06122)。

## 当前榜单快照（不写入生成数据）

本地 API 快照生成于 `2026-09-16T06:08:56.654Z`。当前族级计数为：

| 问题 | 标签 | solved | unsolved |
|---|---|---:|---:|
| AC | MS | 183 | 550 |
| AC | AK | 3 | 9 |
| AC | unclassified | 7,257 | 2,113 |
| Stable AC | MS | 183 | 550 |
| Stable AC | AK | 3 | 9 |
| Stable AC | unclassified | 7,256 | 2,114 |

这是可变的比赛状态，不属于冻结分类数据。尤其是“solved”只表示已有有效 certificate，
不改变题目的来源族。

### 当前最短路线 `<20` 的分布

这里的 `<20` 首先指 SAIR 快照中的远端 `best_length < 20`，不是初始关系词长度。
统计直接读取 Web 数据适配器生成的 `challenges.json`、`solutions.json` 和
`presentations.json`，因此与筛选表显示的本地/远端最短路径使用同一数据语义。

| 路线长度 | AC | Stable AC |
|---:|---:|---:|
| 8 | 2 | 0 |
| 10 | 1 | 2 |
| 11 | 2 | 0 |
| 12 | 0 | 1 |
| 13 | 5 | 2 |
| 14 | 22 | 0 |
| 15 | 21 | 6 |
| 16 | 17 | 22 |
| 17 | 7 | 21 |
| 18 | 10 | 17 |
| 19 | 3 | 9 |
| **合计** | **90** | **80** |

按当前机器题族，AC 的 90 题由 3 个 AK 和 87 个 unclassified 构成；Stable AC 的
80 题由 3 个 AK 和 77 个 unclassified 构成，没有 MS。仓库本地路线覆盖其中
AC 71 题、Stable AC 70 题，分别还有 19 和 10 个远端短解尚未收录；不存在本地
`<20` 而远端最短长度不在 `<20` 的记录。

若 `<20` 指的是**初始总关系长**，则 AC 与 Stable AC 各有 1,089 题：437 solved、
652 unsolved。按初始总关系长的 `(总数 / solved / unsolved)` 分布为：

| 初始总关系长 | 数量 / solved / unsolved |
|---:|---:|
| 9 | 1 / 1 / 0 |
| 11 | 3 / 3 / 0 |
| 12 | 2 / 2 / 0 |
| 13 | 7 / 4 / 3 |
| 14 | 14 / 6 / 8 |
| 15 | 92 / 38 / 54 |
| 16 | 135 / 54 / 81 |
| 17 | 242 / 70 / 172 |
| 18 | 214 / 79 / 135 |
| 19 | 379 / 180 / 199 |

完整机器可读结果见 `solution-status-lt20.json`。在 Web 数据刷新和生成后复现：

```sh
python3 solvers/classification/analyze_solution_status.py
```

## 产物与复现

- `acms-v3-presentations.csv`：逐题分类；只用 AC ID，Stable AC ID 可把 `ac-` 改为 `sac-`。
- `acms-v3-summary.json`：清单哈希、计数、长度分布和识别范围。
- 分类器：`solvers/python/src/acc_search/classify.py`。

从仓库根目录复现：

```sh
PYTHONPATH=solvers/python/src:competition/tools python3 -m acc_search.classify \
  --manifest competition/tools/verifier/data/manifest.json \
  --ms-metadata competition/tools/verifier/data/ms1190_metadata.csv \
  --csv solvers/classification/acms-v3-presentations.csv \
  --summary solvers/classification/acms-v3-summary.json
```

识别层级：

1. MS 优先：官方 MS-1190 行重建后，在 relator 交换、各 relator 循环移位/求逆下精确匹配。
2. AK：枚举 `2n+7 <= 40` 的 `AK(n)`，再加入生成元交换与分别求逆后匹配。
3. 其余标记 `unclassified`，并保留原始总长度、循环约化总长度和两个 relator 长度。

参考：Miller–Schupp, *Some presentations of the trivial group*；
Myasnikov & Myasnikov, *Balanced presentations of the trivial group on two generators and the Andrews-Curtis conjecture*；
Ivanov, *On conjectures of Andrews and Curtis*；以及仓库内官方
`competition/tools/verifier/data/README.md`。

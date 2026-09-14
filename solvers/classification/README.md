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

## 当前榜单快照（不写入生成数据）

本地 API 快照生成于 `2026-09-14T02:50:00Z`。AC 与 Stable AC 的族级计数恰好相同：

| 标签 | solved | unsolved |
|---|---:|---:|
| MS | 183 | 550 |
| AK | 3 | 9 |
| unclassified | 7,256 | 2,114 |

这是可变的比赛状态，不属于冻结分类数据。尤其是“solved”只表示已有有效 certificate，
不改变题目的来源族。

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

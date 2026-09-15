# 精确目标球与压缩后缀表设计构想

> 实现状态：Phase A/B 的首个版本已经实现精确 DAG、2-bit word
> packing、word interning、单 parent、optimal move mask、版本化持久化和
> hybrid 查表。图对称、transporter 与 U1/U2 仍是后续工作。
> target 模式目前默认使用 depth 7；find-any 仍只在显式指定深度时构造表。

> 当前实现已将前向搜索的 `max_word_length` 与目标球边界解耦。目标球
> 默认使用 `auto`：按 `ac-r2-v1` 的长度变化计算给定深度的保守完整界；
> depth 7 的安全界为 47。显式数值边界仍可用于受限实验。

## 1. 动机

从精确有序目标

```text
T = (x, y) = State([1], [2])
```

出发，在冻结的 `ac-r2-v1` 原子 move 图上执行完整分层 BFS，可以枚举固定深度内的全部状态，并得到每个状态到 `T` 的精确最短距离和官方 move 后缀。前向 hybrid/beam 搜索一旦命中该集合，即可查表拼接最短后缀并结束。

目标是把这一目标侧精确搜索结果压缩成可共享、可审计、可恢复证书的只读数据库，并进一步研究哪些图对称和参数化规律可以扩大覆盖或降低存储成本。压缩不能牺牲官方路径的可回放性，也不能把 quotient 图中的距离误称为原始有序 move 图中的最短距离。

初步测量中，`max_word_length=24` 的 depth-6 目标球包含约 `336,477` 个状态。该数字是当前实现和边界下的实验快照，正式格式设计前应由构建器重新生成并记录 manifest、move spec、参数和内容哈希。

首个实现的 release 构建实测如下（临时文件系统，单次运行，仅作为当前版本基线）：

| 指标 | depth 6 / max word 24 |
|---|---:|
| 状态数 | 336,477 |
| 逐层状态数 | 1, 10, 77, 574, 4,453, 35,664, 295,698 |
| 唯一关系子词 | 87,780 |
| 2-bit packed letter bytes | 290,124 |
| 有多个最优下一步的状态 | 102,864 |
| zstd/bincode 文件 | 1,970,657 bytes |
| 构建峰值 RSS | 约 75,828 KiB |
| 构建墙钟时间 | 约 0.66 s |

文件体积包含 metadata、word table、state entries、parent/move mask 和 zstd 压缩；`packed_letter_bytes` 只统计打包后的词正文。构建 RSS 还包含临时 BFS `State`/`HashMap`，不代表加载后的常驻表大小。

将构建期 `HashMap<State, id>` 改为 fingerprint-to-id 索引后，depth-7 / max-word-24 的 2,840,527 个状态仍逐项产生相同的 layer counts、word 数和 optimal-mask 统计。碰撞时进入单独 bucket，并以完整有序状态确认，因此 fingerprint 不是正确性判据。相同机器的 release 实测由约 17.60 秒、614 MiB 峰值降为约 7.02 秒、300 MiB；最终 17 MiB 表格式不变。该数据是单次工程基线，不是跨机器性能保证。

## 2. 证据与声明分层

数据库中的每种条目必须携带证据等级，至少区分：

| 等级 | 含义 |
|---|---|
| `exact_shortest` | 完整无剪枝分层 BFS 在精确有序 `ac-r2-v1` 状态图中首次发现，后缀为全局最短 |
| `symmetry_shortest` | 通过已证明保持 move 图及距离的自同构转换 exact 条目 |
| `verified_suffix` | transporter 或规律构造出有效官方后缀，但未证明全局最短 |
| `restricted_shortest` | 只在明确列出的 move 子集或状态子空间中最短 |

官方 Python verifier 只能认证“路径有效”，不能单独认证“路径最短”。最短性来自完整 BFS 层覆盖、明确的状态相等关系和未剪枝的 move 集。

## 3. 精确最短路径 DAG

### 3.1 不逐条保存所有最优路径

查表求解只需要每个状态的一条最短后缀；分析所有最优路径时，也不应枚举并保存路径列表，因为路径数可能指数增长。应保存分层最短路径 DAG：

```text
state_entry = {
    distance,
    one_parent_move,
    one_parent_state,
    optimal_move_mask?,
}
```

- `distance=d`：状态到 `T` 的精确距离。
- `one_parent_move`：一个满足后继距离为 `d-1` 的 move，足以重建一条最短后缀。
- `one_parent_state`：该 move 的精确后继，可用层内编号表示。
- `optimal_move_mask`：可选 14-bit 位集，记录所有进入 `d-1` 层的 move，用于隐式表示完整最短路径 DAG。

构建器按 BFS 层写入状态。每个非目标状态的 parent 必须严格位于前一层；重建路径长度必须等于 `distance`。

### 3.2 构建边界

每个数据库必须冻结并哈希：

- `move_spec_version` 与 move spec hash；
- 精确有序目标 `([1],[2])`；
- 最大 BFS 深度；
- `max_word_length` 或其他状态过滤边界；
- State 编码版本和自由约化规则；
- 状态数、逐层状态数和数据库内容哈希。

如果使用最大词长等剪枝，只有在能够证明它没有删除深度界限内的更短路径时，才可保留 `exact_shortest` 声明。否则条目只能标为“受当前有界图验证的最短”。

当前 `auto` 界从长度对 `(1,1)` 出发，逐步覆盖 inversion（长度不变）、
multiplication（`(a,b)` 变为 `(a+b,b)` 或 `(a,a+b)`）和 generator-letter
conjugation（相应分量增加 2）的最坏情况；自由约化只会缩短单词。因此该
界不会删除指定深度内的状态。显式边界的表标记为
`bounded_max_word_length`，自动完整界的表标记为 `exact_shortest`。
构建统计同时记录逐层最大单词长度、逐层最大总长度、按来源层统计的长度
剪枝边数，以及恰好触及边界的状态数，用于审计显式边界是否活跃。

## 4. 第一层：无损工程压缩

这一层不改变状态相等关系，优先实现。

### 4.1 字母打包

字母集合只有 `{x,x^-1,y,y^-1}`，可用 2 bit 编码，词长单独存储。长度 24 的词主体只需 6 bytes。解码后必须与当前 `Vec<i8>` 表示逐字母相同。

### 4.2 Word interning

不同状态会重复使用同一个关系子词：

```text
word_table:  word_id  -> packed word
state_table: state_id -> (r0_word_id, r1_word_id)
```

构建阶段统计唯一 word 数、复用率和 interning 后的 bytes/state，再决定使用连续偏移表、trie、DAWG 或其他结构。复杂结构只有在测得显著收益时采用。

### 4.3 分层与 parent 压缩

- `distance` 由所属 layer 隐含，不必逐状态保存。
- move ID `0–13` 只需 4 bit。
- parent 必定位于 `d-1` 层，可保存前一层的局部编号或差分编码。
- 若只用于求一条后缀，省略 `optimal_move_mask`；若用于规律分析，则保留该位集。

### 4.4 查询索引

运行时使用 fingerprint/minimal-perfect-hash 定位候选，但命中后必须比较完整有序状态。哈希相等不能代替状态相等。索引、payload 和 word table 应可 memory-map，并支持只读线程共享。

## 5. 第二层：可证明的图对称压缩

只有真正保持 move 图邻接关系和路径长度的变换才能无损商掉。对候选对称 `S`，必须给出并测试 move 置换 `phi_S`：

```text
S(apply_move(s, m)) == apply_move(S(s), phi_S(m))
```

还必须处理 `S(T)` 是否仍为精确目标。如果目标变成 signed/permuted target，则需要明确的目标正规化 witness；该 witness 的成本不能静默忽略。

候选包括：

- 同时重命名生成元；
- 同时改变生成元符号；
- 某些关系子置换与对应 move 置换；
- 上述操作的有限组合。

实现前应对大量随机状态逐 move 差分，并在小深度完整图上验证轨道内距离关系。只有完成证明或穷举验证边界后，条目才能标为 `symmetry_shortest`。

## 6. 不能免费商掉的等价

以下变换可用于去重或启发式特征，但在官方有序原子 move 图中一般有非零成本：

- 单独反演某个关系子：需要 move `0` 或 `1`；
- 交换 `r0/r1`：目标有序，且 swap 不是免费官方 move；
- cyclic rotation：需要共轭 move witness；
- arbitrary-word conjugation：必须展开为 generator-letter moves；
- canonical relator ordering 或 generator symmetry：必须恢复精确有序证书状态。

因此不能直接用现有 `canonical_state` 作为精确后缀表的 key 并拼接 ordered-state 后缀。

### 6.1 带成本 transporter

这些等价仍可用于扩大查表命中，但必须返回官方 transporter：

```text
original_state
    -- transporter, cost k -->
exact_table_state
    -- table suffix, cost d -->
T
```

所得 `k+d` 是有效上界，通常只能标为 `verified_suffix`。除非证明最短路径必经所选代表元，否则不能标为全局最短。

查询时可枚举有限轨道中的多个 transporter 候选，选择最短的完整官方路径；这仍只是候选集合中的最短，不自动成为完整 AC 图中的全局最短。

## 7. 第三层：人工规律与参数化 portal

从最短路径 DAG 中寻找可参数化的重复结构，用程序规则代替逐状态存储。例如：

```text
r_i = g^(-k) core g^k
suffix = repeat(conjugation_move, k) + core_suffix
```

每条规则统一表示为：

```text
portal_rule = {
    id,
    exact_predicate,
    witness_constructor,
    length_formula,
    proof_scope,
    version,
}
```

规则返回的每个 witness 都必须由 Rust replay 验证。推荐的规则层级是：

- `U0`：禁止后续 move `2–5`，两个关系子独立消去；
- `U1`：允许至多一次 move `2–5` 后进入 U0；
- `U2`：允许至多两次关系子交互后进入 U0/U1；
- signed/permuted generator 的固定短收尾；
- 固定小核心加任意共轭壳；
- 从 exact DAG 归纳出的重复 multiplication/conjugation 链。

人工观察只能提出候选规律。提升为 `exact_shortest` 需要独立证明它覆盖完整 move 集中的所有更短可能；否则保持 `verified_suffix` 或 `restricted_shortest`。

## 8. 运行时查询流程

建议按证据强度和成本查询：

```text
1. exact ordered-state lookup
2. proven graph-symmetry orbit lookup
3. bounded transporter lookup
4. U0/U1/U2 and other portal rules
5. miss: continue hybrid/beam expansion
```

若同一状态有多个命中：

1. 构造所有候选完整原子后缀；
2. Rust replay，丢弃终态不是精确 `(x,y)` 的候选；
3. 选择原子长度最短者；
4. 等长时按固定证据等级和规则 ID 排序，保证确定性；
5. 拼接前向路径后再次 replay，最终交给官方 Python verifier。

日志记录 `lookup_kind`、数据库版本、精确距离或 transporter/portal 长度、最终后缀长度及证据等级。

## 9. 测量先行的实施阶段

### Phase A：生成未压缩基线

生成 depth `0–7` 的精确目标侧分层数据，输出：

- 每层新增和累计状态数；
- 峰值内存和构建时间；
- 完整状态平均 bytes/state；
- 每状态最优 parent 数分布；
- 数据库及 move spec 哈希。

### Phase B：工程压缩

依次测量 2-bit letters、word interning、layer-local parent、4-bit move 和可选 optimal mask。每一步都与未压缩表逐状态差分，并报告压缩率、构建时间和查询延迟；不一次引入多个不可归因的优化。

### Phase C：对称轨道审计

枚举候选有限对称群，测量：

- 轨道大小分布；
- 实际代表元压缩率；
- target stabilizer；
- move permutation 正确性；
- 恢复 witness 的额外长度。

不能保持原始距离的变换移入 transporter 层，不进入 exact quotient。

### Phase D：规律挖掘

在 shortest-path DAG 上统计 U0/U1/U2 覆盖率、首次可闭合距离、重复 move pattern 和参数化共轭壳。候选规则用 held-out 层或独立随机状态验证，避免只记忆生成样本。

### Phase E：搜索 A/B 测试

固定 challenge、seed、jobs 和非 wall-clock 预算，比较：

- 无目标表；
- 未压缩 exact ball；
- 压缩 exact table；
- exact table + symmetry；
- exact table + portals。

主要指标是已解 challenge 数、前向 expanded/generated、峰值内存、查表命中距离、完整证书长度和官方 verifier 通过率。有限预算未命中只能报告 budget exhaustion，不能报告不可达。

## 10. 验收条件

首个可用版本应满足：

1. 构建器可重复生成固定深度数据库，内容哈希稳定。
2. 每个 exact entry 的后缀长度等于 BFS layer，Rust replay 到达 `(x,y)`。
3. 与当前未压缩 `build_target_ball` 在小深度逐状态、逐距离、逐终态一致。
4. fingerprint 冲突由完整状态比较消解。
5. 压缩表在多线程 challenge 间只读共享，并可通过 memory mapping 或等价方式加载。
6. symmetry 条目带 move permutation/target 处理证据；有成本等价不伪装为免费对称。
7. portal 条目明确标注 `verified_suffix`、`restricted_shortest` 或 `exact_shortest`。
8. 所有输出证书通过官方 Python verifier。
9. 报告 depth `0–7` 的真实压缩率、查询延迟和内存，不以理论 bit 数代替实测。

## 11. 非目标

本设计当前不试图：

- 用 canonical quotient 的最短距离替代官方 ordered-state 最短距离；
- 证明任意深度或整个 Andrews–Curtis 图上的可达性；
- 把 heuristic、beam 或 learned policy 的路径称为最短路径；
- 预先保存指数数量的完整最优路径列表；
- 在没有 transporter 的情况下导入 ACME、AC-Solver 或 ACSolverX 的宏动作/商空间路径。

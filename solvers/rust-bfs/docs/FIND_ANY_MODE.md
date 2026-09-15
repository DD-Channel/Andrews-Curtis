# `find-any` 模式需求

## 1. 目的与声明边界

`find-any` 是 `acc-bfs` 的 certificate-producing 搜索模式。它服务于“尽快找到一条官方可验证的 AC 证书”，不要求 hybrid beam 必须直接进入目标球或到达目标状态。搜索抵达一个可由两个关系子的独立操作消去到精确有序目标 `(x, y)` 的 U0 状态后，即可用线性时间构造官方原子 move 后缀并结束。

本模式只改变 hybrid 搜索的闭合条件，不改变 `ac-r2-v1` move 语义、提交格式、SAC 派生规则或 shortening 的正确性要求。

实现及日志必须严格区分以下三种声明：

1. **有效解**：完整原子路径经 Rust replay 后到达 `(x,y)`，并通过官方 Python verifier。
2. **受限后缀最短**：oracle 后缀仅在从命中状态出发、后续禁止 move `2–5`、只允许 `0,1,6–13` 的子空间内最短。
3. **全局最短**：`find-any` 不作此声明；beam 前缀、闭合选择及 shortening 均不能证明完整 AC 路径全局最短。

## 2. 命令行接口与模式语义

新增：

```text
--mode target|find-any
```

- 默认值为 `target`；未提供 `--mode` 时，行为、默认目标球深度及输出必须与当前版本一致。
- v1 仅支持 `--algorithm hybrid-beam --mode find-any`。
- `--algorithm exact-bfs --mode find-any` 必须在搜索开始前以明确的参数错误退出，不得静默退化成 `target`。
- `find-any` 默认不构造目标 BFS 球。仅当用户显式提供 `--target-ball-depth N` 时，才在 U0 oracle 之外额外启用目标球精确闭合；`N=0` 是有效显式设置，表示只包含精确目标状态。
- 对 `--preset coverage-100 --mode find-any`，若未显式提供 `--target-ball-depth`，quick、standard、deep 三阶段的目标球深度均为 `0`，并且不分配或构造目标球。若显式提供 `N`，该值覆盖三个阶段的 preset 深度，不再使用 target 模式当前统一的默认深度 `7`。
- `target` 模式的 preset 和自定义运行继续采用现有目标球策略。

参数帮助和错误信息应说明上述组合约束。参数验证发生在读取 checkpoint、构造目标球或启动 worker 之前。

## 3. U0 独立后缀 oracle

### 3.1 输入、输出与命中条件

oracle 输入一个实际可达的、**有序且已自由约化**的 `State(r0,r1)`，不得对 canonical quotient key 运行。令 `cyclic_core(w)` 重复删除 `w` 的首字母 `g` 与尾字母 `g^-1`，直至两端不再互逆；删除过程同时记录每一层外部共轭。

当且仅当以下条件全部成立时命中：

- `cyclic_core(r0)` 恰为 `[x]` 或 `[x^-1]`，整数编码即 `[1]` 或 `[-1]`；
- `cyclic_core(r1)` 恰为 `[y]` 或 `[y^-1]`，整数编码即 `[2]` 或 `[-2]`；
- 两个核心均非空。

因此空关系子、核心长度不为 1、错误生成元，以及交换顺序（如核心为 `(y,x)`）均必须拒绝。oracle 不允许通过 relator swap、generator symmetry、canonicalization 或 move `2–5` 把拒绝状态转成命中。

返回值至少包含：

```text
None
或 Some { suffix: Vec<u8> }
```

`suffix` 必须是 `ac-r2-v1` 官方原子 move 序列，且从输入的精确有序状态 replay 后到达精确有序目标 `State([1],[2])`。

### 3.2 witness 构造

对每个关系子，按从最外层到最内层的顺序剥离共轭对。若当前词为 `g · w · g^-1`，追加“以 `g^-1` 共轭该关系子”的官方 move。映射固定如下：

| 关系子 | 外层首字母 `g` | 追加 move |
|---|---:|---:|
| `r0` | `x` / `x^-1` / `y` / `y^-1` | `7` / `6` / `9` / `8` |
| `r1` | `x` / `x^-1` / `y` / `y^-1` | `11` / `10` / `13` / `12` |

可先完整处理 `r0`，再完整处理 `r1`；该固定顺序用于保证 deterministic witness。由于两组 move 分别只修改一个关系子，另一关系子保持不变。

剥离完毕后：

- 若 `r0` 核心为 `x^-1`，追加 move `0`；
- 若 `r1` 核心为 `y^-1`，追加 move `1`；
- 两者皆负时固定按 `0,1` 顺序追加。

实现不得仅信任字符串剥离逻辑。每次 oracle 返回 `Some` 时，必须调用 Rust 的官方 move replay，从原输入状态验证 `suffix` 的终态严格等于 `(x,y)`；不一致应作为内部错误处理，而不是搜索未命中。

oracle 时间复杂度为 `O(|r0|+|r1|)`，除返回 witness 外的额外空间同阶或更优。其最短性只针对 move 集合 `{0,1,6,7,8,9,10,11,12,13}`：每个共轭 move 至多剥去当前关系子的一层外部共轭，负核心另需一次 inversion。不得把这一性质描述成完整 AC move 集合下的最短性。

## 4. hybrid 闭合顺序与路径选择

每个 macro layer 在生成下一层 successor **之前**，对当前 beam 中的实际状态检查闭合；初始状态所在的 depth 0 beam 也必须检查。因此已经是 `(x,y)` 的输入返回空后缀和零长度解。

对每个被检查的 beam node：

1. 运行 U0 oracle；
2. 若本次运行显式启用了目标球，也检查精确 `State` 是否位于目标球；
3. 对每种命中构造完整候选：`node.atomic_path + closure_suffix`；
4. Rust replay 完整候选，拒绝任何未到达 `(x,y)` 的内部结果；
5. 同一检查点有多种闭合时，选择完整原子路径较短者；等长时使用固定优先级 `independent_suffix` 优先于 `target_ball`，随后沿用当前 beam/node 的确定性顺序。

目标球中保存的反向路径必须继续按现有规则转换为合法正向官方 moves。闭合成功后仍运行现有 shortening；shortcut 只有在精确端点不变且严格缩短时才能接受。最终写入 TXT/SAC 的路径必须再次由 Rust replay 验证。

在同一 macro layer 有多个 node 命中时，实现必须比较该层所有命中候选的完整原子长度后再选择；不得让并行 worker 完成先后改变结果。该选择仅是当前层候选间的确定性择优，不构成全局最短性证明。

## 5. checkpoint 与兼容性

checkpoint 格式版本必须升级。被序列化并参与恢复一致性检查的搜索配置新增：

- `mode`：`target` 或 `find-any`；
- 目标球策略：`disabled` 或 `explicit(depth)`；在 `target` 模式下记录其现有的有效策略/深度；
- 每阶段最终生效的 target-ball depth，而不只是原始 CLI 值。

旧格式 checkpoint 必须以 `checkpoint version mismatch`（或同等明确错误）拒绝。新格式中 mode、策略或有效深度任一不匹配时，必须以 configuration mismatch 拒绝恢复。不得把缺失字段补默认值后继续运行。

默认 `find-any` 不序列化目标球，也不因目标深度分配目标侧搜索结构；其目标侧额外内存为 `O(1)`，不随任何 preset 的历史默认深度增长。oracle 自身无跨状态缓存要求。

## 6. 输出与 JSONL

现有 TXT 行、`--emit-sac` 的 `[16,15]` 后缀、内部 replay、输出顺序和 shortcut 规则保持不变。官方 Python verifier 仍是最终证书权威；程序不得因 oracle replay 成功而省略外部验收。

每条 JSONL run 记录新增：

| 字段 | 类型 | 定义 |
|---|---|---|
| `mode` | string | `target` 或 `find-any` |
| `closure` | string/null | `independent_suffix`、`target_ball`，未解时为 `null` |
| `oracle_suffix_length` | integer/null | 被选中的 oracle 原始后缀长度；非 oracle 闭合或未解为 `null` |
| `last_interaction_move_index` | integer/null | 最终输出 AC 路径中最后一个 move `2–5` 的零基下标；不存在时为 `null` |
| `independent_tail_length` | integer/null | 已解时为最终输出 AC 路径长度减去最后一次 `2–5` 后的起始位置；若无 `2–5`，等于完整路径长度；未解时为 `null` |

`last_interaction_move_index` 与 `independent_tail_length` 在 shortening 完成后按最终 AC 路径计算，不包括 SAC 的 `[16,15]`。若最后一个交互 move 的下标为 `i`、最终长度为 `L`，则 `independent_tail_length = L-i-1`。`oracle_suffix_length` 则记录 shortening 前、闭合时实际选用的 oracle witness 长度，便于区分 oracle 构造和最终路径结构。

终止原因新增并严格区分：

- `solved_independent_suffix`：被选中的闭合来自 U0 oracle；
- `solved_target_ball`：被选中的闭合来自目标球。

预算耗尽、长度限制、时间限制和错误继续使用现有原因。成功记录的 `closure` 必须与终止原因一致。

## 7. 测试要求

### 7.1 oracle 单元测试

至少覆盖：

- 已是目标 `([1],[2])`，返回空 witness；
- 四种正负核心组合，负核心分别追加 `0`、`1`；
- `r0`、`r1` 各自的多层、混合生成元共轭，核对精确 move witness；
- 错误生成元和交换核心；
- 任一或两个空关系子；
- 所有命中 witness 经 Rust replay 后严格到达 `(x,y)`。

### 7.2 受限精确性测试

对预先界定的小最大词长状态空间，从 `(x,y)` 使用且仅使用 `{0,1,6–13}` 做精确 BFS。逐状态比较：

- BFS 可达集合与 oracle 命中集合相同；
- oracle witness 长度等于受限 BFS 最短距离；
- replay 终态和有序性正确。

测试必须记录最大词长/深度界限，避免把有限枚举结果表述成无界完整 AC 证明。

### 7.3 Python 差分测试

提供独立 Python 参考实现，以固定 seed 生成至少 10,000 个有序、自由约化状态，包含命中与拒绝样本。逐项比较：

- 是否命中；
- witness move 序列（包括固定顺序）；
- Rust 与 Python replay 的终态。

差分测试失败时输出 seed、输入关系子、双方 witness 和终态，以便复现。

### 7.4 集成与回归测试

- 默认 `hybrid-beam --mode find-any` 不调用/构造目标球；可用测试注入计数器或等价可观测点证明。
- 显式 `--target-ball-depth` 时两种闭合同时有效，并覆盖 oracle 较短、目标球较短及等长 tie-break。
- `coverage-100` 的显式深度覆盖全部阶段；未显式设置时三阶段均禁用目标球。
- `exact-bfs --mode find-any` 在启动搜索前失败。
- `target` 默认行为和既有解路径回归不变。
- checkpoint 可恢复结果与不中断运行一致；旧版本、mode 漂移和目标球策略漂移均被拒绝。
- 固定 seed、无 wall-clock 限制时，固定 jobs 与跨 jobs 的证书和日志关键字段保持确定性（elapsed time 除外）。
- TXT 与可选 SAC 输出全部通过官方 Python verifier。

## 8. 验收标准

实现仅在以下条件全部满足时验收：

1. 至少一个已知可解样例由 U0 oracle 命中并产生完整证书，终止原因为 `solved_independent_suffix`。
2. 所有测试产生的 AC/SAC 证书均通过官方 Python verifier。
3. 默认 `find-any` 没有目标球构造，目标侧额外内存为 `O(1)`；显式目标球仍可工作。
4. oracle 单测、受限 BFS 精确性测试、至少 10,000 状态差分、模式/checkpoint/确定性回归全部通过。
5. 用户文档和日志明确区分“有效解”“受限后缀最短”“全局最短”，且不把有限 beam 未命中称为不可达或反例。

## 9. v1 非目标

v1 不包括：

- U1/U2 或其他 interaction-depth oracle；
- 完整 AC 路径的全局最短性证明；
- exact bidirectional BFS 的算法改造；
- relator/generator 对称性商空间上的证书搜索；
- ACSolverX 或其他外部模型集成。

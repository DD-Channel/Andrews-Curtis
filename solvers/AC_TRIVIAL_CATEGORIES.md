# AC-trivial 题目与系统求解器

本文只讨论普通 Andrews--Curtis 移动。Stable AC 的可解性、长度可约性和普通
AC-trivial 是不同命题，不在表中相互替代。

## 题库中的已证明类别

`classification/literature-v1-presentations.csv` 对 10,115 个 presentation 给出可重叠
的充分定理标签。当前精确可判定的标签并集覆盖 172 题：

| 类别 | 命中 | 已知结论 | 当前证书生成后端 |
|---|---:|---|---|
| 总关系长不超过 12 | 6 | 该有限范围全部 AC-trivial | 已知证书目录；未收录输入回退双向 BFS |
| `AK(2)` | 3 | AC-trivial | 对称归一化与模板证书编译；失败时回退双向 BFS |
| `MS(1,w)` | 154 | 对所有定义允许的 `w` AC-trivial | 构造性 rewrite 模板；重叠子族按更具体类别调度 |
| `MS(n,w*)`, `w*=y^-1xyx^-1` | 14 | 对所有 `n>=1` AC-trivial | 闭式 rewrite 模板；`n=10` 超官方 work 限制 |
| `MS(2,w_k)`, `w_k=y^-k x^-1yxy` | 7 | 对所有整数 `k` AC-trivial | substitution supermoves |
| Romary--Zupan `P(3,2;4/d)` 显式代表 | 0 | 两个参数分支均 AC-trivial | 尚未实现模板编译器 |

计数有重叠，不能相加。另有 thickenable presentation 的结构性无穷类，但当前关系词
数据不足以用轻量句法规则可靠判定，因此尚未作为题库标签或自动求解入口。

## “证明存在”与“生成证书”

分类器只回答某个已发表的充分定理是否覆盖题目。系统求解器还必须产出由官方
`ac-r2-v1` verifier 接受的原子 move 序列。有限搜索失败只表示预算耗尽，不能推翻
定理，也不能作为反例证据。

可信链为：

1. `literature-v1` 精确识别定理类别；
2. 类别调度器选择专用后端；
3. 后端生成原子 move 序列；
4. 官方 verifier 重放成功后才写入 TXT；
5. JSON 报告分别记录 `theorem_status` 和 `certificate_status`。

## 第一阶段实现

`acc_search.literature` 已提供统一类别调度：`AK(2)` 将一个已验证参考证书沿生成元
有符号置换、关系子交换及关系子的循环移位/求逆编译到输入代表，并用短路线修正目标
方向。短长度类的题库代表使用有限证书目录，未收录的同类输入回退到精确状态的双向
分层 BFS。三个 Miller--Schupp 子族使用能展开为官方原子移动的 substitution 搜索。
重叠标签按更具体子族优先，但全部证明理由都会保留在报告中。

从仓库根目录按类别运行：

```sh
PYTHONPATH=competition/tools:solvers/python/src \
python3 -m acc_search.literature_cli \
  --manifest competition/tools/verifier/data/manifest.json \
  --classification solvers/classification/literature-v1-presentations.csv \
  --category 'ms(1,w)-all-w' --limit 20 \
  --max-expanded 100000 --max-depth 100 --max-total-length 256 \
  --output runs/submissions/ms1.txt \
  --report runs/reports/ms1.json
```

实现顺序如下：

1. `AK(2)`：对称模板编译已实现并覆盖题库的三个代表；下一步把模板来源和中间
   对称变换写入报告。
2. 短长度类：有限证书目录已补齐；结合更具体的 AK/MS 调度，可在零通用搜索预算下
   复现题库中的完整六题覆盖。
3. `MS(1,w)`：四条定向 rewrite、到 `x^a y^b x^-a` 的正规化、每步原子 AC move
   编译、正规形收尾以及题库对称代表搬运均已实现。公开元数据的全部 170 个 `n=1`
   规范展示通过逐步重放；题库中 146 个仅带 `MS(1,w)` 标签的 presentation 全部由
   正式模板求解并通过官方 verifier，路径长度为 142--1,500。另有 8 个同时属于
   `MS(n,w*)` 的重叠项，当前按更具体类别优先，仍走下一阶段的子族调度。
4. `MS(n,w*)`：参数提取、`2^n-1` 次 rewrite 的闭式 descriptor、正规形收尾和
   对称搬运均已实现。题库 14 个代表中，`n<=9` 的 12 个通过官方 verifier；两个
   `n=10` 代表的有效理论路线需要约 5.86M work，超过官方 5M 上限，因此明确回退
   搜索而不输出无效证书。
5. `MS(2,w_k)`：尚需实现参数提取和构造性模板，避免把一般 MS 搜索成功率误当作
   无穷族算法。
6. R-link 与 thickenable：只有在能从输入恢复构造数据并生成 move 证书后才启用。

当前后端是“按已证明类别选择的有界证书搜索”，尚不是对应论文证明的完整构造化。
因此报告中的 `not_found` 应继续交给更高预算或下一阶段模板求解器，而不是改写分类。

## 已知证书缩短

Rust `shorten-certificates` 对已有 AC TXT 做端点保持的后处理：先消除相邻逆 move，
再以 complete target table 为每个路径前缀查询精确最短后缀，最后按指定顺序对局部
窗口做双向 BFS 替换。目标球只证明被替换后缀最短；保留前缀和完整路径不因此具有
全局最短性。

对 SAIR submission 901 中 152 条 AC 路径运行 `--windows 6,7` 后，148 条变短，
总 move 数从 74,541 降为 29,737（减少 44,804，约 60.1%）；中位数从 439.5
降为 151.5，最大值从 1,500 降为 847。输出
`solutions/discovery/literature-901-shortened-ac.txt` 的 152 条路径已全部通过官方
Python verifier。原 submission 901 文件保持不变，缩短文件在正式提交前继续标作
本地未登记证书。

与 `2026-09-16T06:08:56.654Z` 的 SAIR 在线快照比较，缩短后的 152 条 AC 路径中
没有一条优于在线记录；两条匹配当前在线最佳：`ac-08491` 为 8 步、`ac-07445`
为 13 步，其余 150 条更长。这两条在原 submission 901 中已经是相同长度，因此
本轮后处理没有新增在线最佳。若机械追加 `[16,15]`，对应的 `sac-08491` 10 步与
`sac-07445` 15 步同样匹配当前 Stable AC 在线最佳，其余 150 条仍更长。“在线最佳”
只描述当前 `best_length`，不等价于数学上已证明的全局最短。

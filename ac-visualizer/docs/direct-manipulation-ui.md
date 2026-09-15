# ACC 直接操作工作台规范

状态：已实现。本文是当前工作台的行为与架构约定。

## 1. 目的

工作台应让用户直接操作当前二生成元 Andrews–Curtis 表示 (r₀, r₁)，检查和编辑线性路线。用户无需先把 move ID 或代数公式翻译成局部效果。路线列表负责记录推导，但不是主要编辑面。Stable AC 题目只用于静态显示，不进入可编辑状态模型。

本文只覆盖 AC move 规范 ac-r2-v1；Stable AC 保持只读。

## 2. 必须满足的结果

界面必须：

- 以固定宽度视觉 token 显示每个生成元；
- 使用颜色之外的冗余线索区分生成元及其逆元；
- 在被操作的关系子附近提供反演、乘法和共轭；
- 在执行前通过 hover 或 focus 显示精确自由约化结果；
- 标明候选操作造成的拼接边界或端点变化；
- 只执行官方原子 move，每次单击只创建一个路线节点；
- 保持验证器使用的有序线性词语义；
- 允许替换视觉表示，而不改变 move 语义或 workspace 状态。

界面不得：

- 把循环移动当成免费等价；
- 把所有共轭都称为循环移动；
- 隐藏增长 move，或将其标成错误；
- 从 DOM、CSS class、颜色或显示文本反推操作；
- 在 UI 组件中实现第二套自由约化逻辑。

## 3. 领域语义

### 3.1 权威操作

所有状态转换必须经过领域层。UI 只能请求预览或执行 move，不能自行构造结果。

```ts
type Generator = 1 | -1 | 2 | -2;
type Word = readonly Generator[];
type Presentation = readonly [Word, Word];
type MoveId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

interface MoveResult {
  moveId: MoveId;
  before: Presentation;
  unreduced: Presentation;
  after: Presentation;
  reduction: readonly [ReductionTrace, ReductionTrace];
  totalLengthBefore: number;
  totalLengthAfter: number;
}
```

预览与执行必须使用同一个转换实现。同一状态和 move ID 的预览结果必须等于最终写入 workspace 的结果。

### 3.2 自由约化 trace

```ts
interface Cancellation {
  leftSourceIndex: number;
  rightSourceIndex: number;
  generator: 1 | 2;
}

interface ReductionTrace {
  sourceTokens: readonly SourceToken[];
  cancellations: readonly Cancellation[];
  survivingSourceIndices: readonly number[];
}
```

每个来源 token 必须说明它来自目标关系子、另一关系子、另一关系子的逆或共轭元。trace 是解释元数据，约化后的词仍是权威结果。长词折叠时必须保留原始索引，不能用折叠后的显示索引查询 trace。

### 3.3 候选模型

应用层从当前 presentation 一次性派生 14 个候选：

```ts
type MoveKind = "inversion" | "multiplication" | "conjugation";
type EffectClass = "shorter" | "same-length" | "longer";

interface MoveCandidate {
  moveId: MoveId;
  kind: MoveKind;
  targetRelator: 0 | 1;
  label: string;
  result: MoveResult;
  effect: EffectClass;
  lengthDelta: number;
  cancellationCount: number;
  rotationInterpretation?: RotationInterpretation;
}
```

候选派生属于 application/presentation-model 层。它可以增加解释标签，但不能改变 move 结果。

## 4. Token 表示

### 4.1 普通密度

每个字母占一个固定宽度圆角矩形：

- x 为蓝色，上下边各有一个居中的三角缺口；
- y 为橙色，仅上边有三角缺口；
- 正向生成元使用实心填充；
- 逆元使用高透明度中心和同生成元颜色的边框；
- token 内保留 x、x⁻¹、y、y⁻¹ 文本。

颜色、正逆方向、缺口和文字共同编码符号。外观由语义 CSS 变量控制，不得依赖网络字体。

### 4.2 高密度

路线及候选摘要中的 token：

- 不显示字母公式；
- 省略缺口并压缩成小矩形；
- token 之间无缝排列；
- r₀ 与 r₁ 上下两行显示。

路线初态标签显示“初态”和 len(r₀)+len(r₁)。路线行 tooltip 必须用 x/y 数学公式展示两个完整关系子，不能暴露内部整数编码。

### 4.3 消去线索与长词

trace 标记的消去 token、保留 token 和新引入 token 必须有不同线索。长词预览可以折叠不受影响的中间片段并显示省略号，避免出现无法操作的横向滚动条。步骤检查器负责逐 token 完整检查。

## 5. 主界面布局

固定顶栏下方是三个区域：

1. 左侧：可折叠的题库、搜索和过滤；
2. 中间：紧凑的直接操作画布；
3. 右侧：统计、环图偏好、路线命令、倒序历史和本地路线。

顶栏显示产品名称、当前题号和目标状态。中央不重复这些字段。右栏顶部显示 move 规范、显示环图开关、路径深度、总长度、work 和指数和。

桌面中央按内容高度依次排列：

1. r₀ surface；
2. 两栏排列的四个乘法候选；
3. r₁ surface。

r₀/r₁ 卡片不得拉伸填满视口剩余高度。窄屏不能直接隐藏右栏命令；在较窄桌面保留紧凑三栏，在移动宽度将右栏排到中央画布下方。

## 6. 关系子直接操作

### 6.1 原词与反演

每个关系子用同一标签列对齐原始线性词和完整反演词。反演必须同时表现顺序反转和逐 token 取逆。单击反演行分别执行 move 0 或 move 1。

### 6.2 共轭

四个共轭候选单独占一行。每个按钮必须显示：

- move ID 与“共轭”分类 tag；
- shorter/same/longer 长度 tag；
- trace 支持时显示“循环左移”或“循环右移”，否则显示“普通共轭”；
- 约化结果的紧凑 token 序列。

只有端点消去确实对应循环移动时才能使用循环移动标签。

### 6.3 环图

环图是线性词的辅助投影，位于中央画布右侧的独立列。cut 始终可见，不支持拖动或免费旋转。显示开关位于右栏，作为本地 UI preference 保存，不进入 workspace。

## 7. 乘法候选

四个官方乘法 move 在 r₀ 与 r₁ 之间按两栏排列：

- r₀ ← r₀r₁；
- r₀ ← r₀r₁⁻¹；
- r₁ ← r₁r₀；
- r₁ ← r₁r₀⁻¹。

每张卡显示 move/class tag、长度变化、公式、上下排列的两个操作数和约化结果。r₀
始终在上、r₁ 始终在下；目标词尾和追加词首围绕同一中心位置对齐，使上下重叠部分明确
表示可消去部分。界面不再使用“拼接边界”文字或装饰性分割横线。不能暗示左乘或额外
关系子变体也是原子 move。

## 8. 预览与执行

hover 和 focus 使用同一 intent handler，只改变瞬时预览状态，不创建步骤。单击候选就是明确的执行动作，直接创建且只创建一个末尾步骤；不存在固定预览或二次确认按钮。

反演和共轭预览位于视口中央，乘法预览位于页面下部。反演和共轭的 before、unreduced、
after 三行围绕同一视觉中心对齐。乘法预览复用卡片的上下双行操作数表示，使可消去部分
上下对齐；下方结果使用相同的拼接中心对齐，超长时只在结果两端省略。

普通预览宽度为 920 px 或可用视口宽度中的较小者。如果任一行超过 26 个 token，预览可
扩展到视口宽度的 90%。普通变换折叠不受影响的中部；乘法优先折叠远离拼接中心的两端，
保留目标词尾和追加词首，而不是显示不可操作的滚动条。

每个候选的 accessible name 必须包含 move ID、公式、目标关系子、长度变化和消去数量。

## 9. 路线行为

只有查看路线末尾时才能执行候选；执行后新增并选中一个步骤。从历史步骤只能查看当时状态，不能在序列中间插入操作。路线面板保持扁平倒序列表，展示步骤 tag、长度效果、两行紧凑状态和总长度。

题目状态由独立的线性状态对象管理，只接受 move 0–13。它按需提供完整操作序列和任一步状态；undo 删除末尾步骤并保存为可重做步骤，redo 恢复该步骤，在 undo 后执行新操作会清空 redo。已知本地路线和 TXT 路线均按原顺序填充。workspace 继续只持久化原子 move 路径与 presentation，不保存 hover、环图开关或其他视觉状态；IndexedDB schema 和 TXT 导入导出格式保持兼容。

## 10. 组件边界

```text
domain/ac
  词约化、反演、move 应用、replay、limits

application/move-candidates
  MoveResult、trace、效果分类、候选标签

workspace
  线性题目状态、持久化、导入导出

ui/primitives
  GeneratorToken、TokenWord、EffectBadge、MoveTag

ui/presentation
  RelatorSurface、RingProjection、MultiplicationCandidates、
  MovePreview、PresentationWorkbench

ui/routes
  RouteList

ui/checker
  StepChecker
```

组件只接收 typed props 并发出 MoveId，不能解析公式文本、CSS class 或 DOM 来决定操作。

## 11. 状态流

```text
选中的路线节点
  → 权威 Presentation
  → 派生 MoveCandidate[]
  → 渲染 presentation 组件
  → hover/focus 预览 MoveId，或单击执行 MoveId
  → workspace command 调用领域操作
  → 新增并选中路线节点
```

## 12. 可访问性

- 每个普通视觉 token 提供准确的生成元和方向 accessible name；
- 纹理与形状区分在灰度和常见色觉缺陷下仍有效；
- 所有候选可用键盘到达；
- focus 与 hover 提供相同预览；
- 环图必须有等价的线性操作控件；
- reduced-motion 设置关闭非必要动画；
- 长词不能迫使用户操作不可交互的横向滚动条；
- 窄屏仍能访问 undo/redo、导入、检查、导出及环图开关。

## 13. 验证要求

### 13.1 领域与候选

- trace 能重建级联消去和零消去的准确结果；
- 14 个 MoveId 恰好各出现一次；
- 每个候选结果等于 applyMove；
- rotation 标签只能由 trace 支持；
- multiplication 只标记跨拼接边界的消去；
- inversion 正确反序并逐 token 取逆。

### 13.2 组件

- 四种 token 具有固定尺寸、冗余视觉编码和 accessible name；
- 长词折叠保留原 trace 索引；
- 每个候选发出声明的 MoveId；
- focus/hover 不改变 workspace；
- 单击只创建一个节点；
- 长词使用 90% 宽预览；
- 路线 tooltip 使用数学公式。

### 13.3 端到端

用户必须能够选择 AC 题目、预览三类共 14 个 move、单击执行、查看历史步骤但不能从中插入操作、切换环图、检查步骤并导出路线。Stable AC 仅静态显示。Playwright 同时覆盖桌面、较窄桌面和移动宽度下的路线命令可达性。

最终交付必须通过：

```sh
pnpm data:check
pnpm test
pnpm test:e2e
pnpm build
pnpm format:check
```

# Tech Design Skills

从 PRD 开始，首次创作时**六个阶段逐一展示，人工确认后再继续**。已有设计修订先评估影响面，只重新确认实质受影响的阶段。正式送审仍需通过整稿自动校验。实质变更须重新进行整体人工技术评审，评审通过且实施阻塞项清零后，AI 直接按这一版 Markdown 开发。

[安装到 Codex](#安装到-codex) · [六阶段创作](#从业务需求到技术评审) · [增量修订](#按影响面修订) · [校验与送审](#校验与送审) · [与 Matt Pocock Skills 的完整协同流程](#与-matt-pocock-skills-的完整协同流程) · [下载插件包](dist/tech-design-skills.zip)

## 选择一个入口

五个 Skill 可以独立使用。已有设计可以直接评审、验证或修订。只有设计向导需要显式选择，其余四个也支持清晰的自然语言请求。

| 我现在需要什么 | Skill | 默认行为 |
| --- | --- | --- |
| 看项目进度，确定下一步 | [`ask-architect`](plugins/tech-design-skills/skills/ask-architect/SKILL.md) | 只读，给出判断依据与一条可复制的指令 |
| 根据 PRD 写设计，或在新会话继续 | [`tech-design-write`](plugins/tech-design-skills/skills/tech-design-write/SKILL.md) | 逐阶段保存正文与证据，停下等待人工确认 |
| 核对需求覆盖、图文契约和送审条件 | [`tech-design-verify`](plugins/tech-design-skills/skills/tech-design-verify/SKILL.md) | 只读，报告已经验证的内容、缺口和阻塞项 |
| 找出方案会在哪里失败，比较替代方案 | [`tech-design-review`](plugins/tech-design-skills/skills/tech-design-review/SKILL.md) | 只读，按风险列出反例、影响、建议与复验方法 |
| 处理需求变更、技术约束或评审意见 | [`tech-design-revise`](plugins/tech-design-skills/skills/tech-design-revise/SKILL.md) | 方案明确后评估影响面，获准后局部修订和复验，核对沿用依据 |

例如，PRD 要求待办在 60 秒内关闭。**验证**会追查这条时限从哪一刻开始计算、验收用例能否覆盖边界。**评审**会构造反例，假设每 60 秒轮询一次，一条消息刚好错过轮询，后续还要处理 5 秒，关闭耗时就可能接近 65 秒。

## 安装到 Codex

个人开发用全局软链接，团队分发可用原生插件市场。**两种方式选一种**，避免同名入口重复出现。校验器依赖 Node.js 18.3+，使用内置模块。Matt Pocock Skills 可选。

### 方式一 · 全局软链接

将本仓库放在长期保留的目录，在仓库根目录执行。

```sh
node scripts/link-skills.mjs
node scripts/link-skills.mjs --check
```

脚本将五个入口分别链接到 `~/.agents/skills/`，自动升级原来指向本仓库根目录的 `tech-design-write` 链接。遇到同名普通文件、目录或指向其他位置的链接时会停止并保留原状。更新源码后重新运行检查。移动仓库前执行 `node scripts/link-skills.mjs --unlink`，只移除指向本插件的链接。

### 方式二 · Codex 原生插件

在本仓库根目录运行以下命令。也可以下载 [tech-design-skills.zip](dist/tech-design-skills.zip)，解压到固定位置，进入含 `.agents/` 和 `plugins/` 的 `tech-design-skills/` 目录后执行同一组命令。

```sh
codex plugin marketplace add "$PWD"
codex plugin add tech-design-skills@tech-design
codex plugin list --marketplace tech-design --json
```

保留已注册的市场目录。更新本地市场内容后，可依次执行 `codex plugin remove tech-design-skills@tech-design` 和 `codex plugin add tech-design-skills@tech-design` 刷新安装。

旧版 [tech-design-write.zip](dist/tech-design-write.zip) 仅供回退。先移除新版安装，再把旧包解压到空闲的 `~/.agents/skills/` 目标位置。旧包没有逐阶段人工确认检查。新版保留原设计指纹算法，新增的阶段记录见[阶段确认与续写](#阶段确认与续写)。

## 在业务项目中使用

在 Codex 中输入 `$` 后按名称选择。实测 Codex 会显示插件前缀，例如 `$tech-design-skills:ask-architect`。如果客户端只显示短名，选择对应的 `ask-architect` 即可。已打开的会话若未刷新列表，可新开会话。

```text
$tech-design-skills:ask-architect 查看 docs/prd/travel.md 和 docs/tech-design/withdrawal/，
告诉我下一步该做什么，给出理由和一条能直接使用的指令。
```

有明确目标时，直接选择对应入口。以下请求可分别使用。

```text
$tech-design-skills:tech-design-write 根据 docs/prd/travel.md 和现有审批、待办模块，
设计“差旅申请撤回”，保存到 docs/tech-design/withdrawal/。从第 1 阶段开始，
逐条核对 PRD，展示本阶段成果和需要产品确认的规则。

$tech-design-skills:tech-design-write 继续 docs/tech-design/withdrawal/，先核对进度和最新 PRD，
找出最早还需确认或修订的阶段，展示该阶段成果。

$tech-design-skills:tech-design-verify 只读核对 docs/tech-design/withdrawal/ 与 PRD，
重点检查 ACC-0003、时序图、事件契约和故障恢复验收，说明能否送审。

$tech-design-skills:tech-design-review 独立审查 docs/tech-design/withdrawal/ 的异步关闭链路，
构造最坏延迟和重复投递反例。将意见另存为新一轮评审记录，保留原设计。

$tech-design-skills:tech-design-revise 对照旧版与 docs/prd/travel.md，
分析 ACC-0003 从 60 秒缩短到 30 秒的影响。先只列受影响的设计和验收场景。
```

PRD 格式不限。已有验收编号会沿用，缺少编号时会建立原文引用。只有口头需求时，先确认目标、范围和验收结果。遇到关键决策或冲突时，先处理本阶段中不受影响的部分，解决问题后再提交本阶段成果。

## 从业务需求到技术评审

| 阶段 | 这一步要回答的问题 |
| --- | --- |
| 1. 需求基线 | 谁要达成什么结果？已有实现、约束、非目标和验收依据是什么？ |
| 2. 业务架构与行为 | 哪些是用户操作，哪些是必要的支撑用例？状态如何变化，失败或并发时用户看到什么？ |
| 3. 领域与系统上下文 | 哪个限界上下文拥有规则和数据？系统之间依赖什么契约？ |
| 4. 技术架构与选型 | 仓库、模块、运行链路和数据如何组织？关键方案为何能满足性能、稳定性和扩展性要求？ |
| 5. 上下文详细设计与实施规范 | 共同遵守哪些实施规范？各上下文如何逐场景处理接口、存储、事件和异常？哪些契约需要共享？ |
| 6. 交付与验证 | 每条需求能否追溯到可观察的验证结果？上线、回滚、监控和故障恢复是否可行？ |

新系统先划分能力与边界，存量变更先查代码、测试与历史决策。每阶段回查 PRD 并实际运行阶段校验，第五阶段逐个检查上下文。用 DDD 战略设计明确职责和边界，代码可以按项目需要选择战术模式。**先按限界上下文拆分详设，再在上下文内逐场景推进。** 共享契约由提供方维护一份，其他场景引用。业务指标、系统指标和质量约束贯穿各阶段。

详细设计优先[按问题选择 UML 图](plugins/tech-design-skills/shared/references/diagrams.md#详设选图)。例如，用[审批时序图](tests/fixtures/withdrawal/contexts/approval.md#sc-approval-002)看撤回与审批竞争时谁先提交，用[待办状态机图](tests/fixtures/withdrawal/contexts/todo.md#sc-todo-001)看重复投递能否改变关闭结果。正文只补充图外的约束、例外和验证入口。

### 阶段确认与续写

每阶段结束时，Skill 会列出成果链接、关键选择、对应的 PRD 条目、校验结果、剩余风险和下一阶段的范围，保存进度后停在「待确认」。即使一开始要求“写完并送审”，也会在第 1 阶段结束时先停下。

| 你可以这样回复 | 接下来会发生什么 |
| --- | --- |
| “第 2 阶段的并发规则有误，请补上审批先提交的情形。” | 留在第 2 阶段，修改用例和状态机，复查后重新展示 |
| “确认刚才展示的第 2 阶段，进入第 3 阶段。” | 核对内容未变，登记依据并复查，再开始第 3 阶段。完成后再次等待 |
| “确认第 6 阶段，请送审。” | 复查全部阶段记录和当前稿，实际送审通过后进入「待评审」，等待整体人工技术评审 |

无需照抄固定口令。确认必须明确针对已经展示的成果。单条业务规则的答复、提前同意全部阶段、仅说“继续”或 AI 预审通过，都不能代替阶段确认。第五阶段仍按场景和上下文逐步推演，整阶段集中确认一次。

**中断后**，依据 [progress.md](tests/fixtures/withdrawal/progress.md) 和原始记录恢复。待确认期间展示内容有变化时，重新展示。已有完整确认的设计按下方增量流程处理。

**旧设计升级**时，原先的「已完成」不能证明人工确认。已有设计可只读查看。需要续写、修订、送审或实施交接时，请按[阶段确认规则](plugins/tech-design-skills/shared/references/verification.md#阶段人工确认)核实原始依据，缺少记录的阶段依次重新展示和确认。避免把历史整体评审结论补写成六次确认。

### 评审时从哪里读

默认每项交付放在 `docs/tech-design/<feature-slug>/`。从[主文档模板](plugins/tech-design-skills/shared/assets/templates/design.md)起稿，六章与上表逐一对应。第四章解释架构和选型，第五章汇总公共实施规范、各上下文实施约定及跨上下文契约索引。第六章给出系统级验收和交付方案。

第五阶段为每个限界上下文创建一份[详设](plugins/tech-design-skills/shared/assets/templates/context.md)，单一上下文也独立成文。模板内的相对链接按输出位置 `contexts/<slug>.md` 解析。七章依次说明职责与边界、业务规则与核心机制、场景详设、领域模型与状态、数据模型与持久化、接口契约、质量约束与实施验证。用三列导航找到所需章节，再沿稳定编号查看权威定义。具体主题按业务需要增减，详见[设计文档组织规范](plugins/tech-design-skills/shared/references/document-organization.md)。

| 文件 | 读者和用途 |
| --- | --- |
| [design.md](tests/fixtures/quota/design.md) | 从差旅撤回的需求和架构进入[实施规范与契约索引](tests/fixtures/quota/design.md#上下文详细设计与实施规范) |
| [contexts/approval.md](tests/fixtures/quota/contexts/approval.md)、[contexts/budget.md](tests/fixtures/quota/contexts/budget.md) | 分别查看审批和预算的规则、状态、持久化、契约和联调样例 |
| [verification.md](tests/fixtures/quota/verification.md) | 逐条核对需求追溯、内容复核证据、自动校验结果和人工评审记录 |
| [progress.md](tests/fixtures/quota/progress.md) | 恢复进度，核对阶段确认记录、待决问题、意见处置和下一步 |
| [reviews/1.1-01.md](plugins/tech-design-skills/shared/assets/templates/review.md)（可选） | 保存某版某轮的 AI 意见快照，链接展示模板。每轮新建，不覆盖历史意见 |

例如，[ACC-0008](tests/fixtures/quota/prd.md) 要求重复投递只释放一次额度。评审人可以沿着[审批的撤回事件契约](tests/fixtures/quota/contexts/approval.md#ct-approval-001) → [预算的释放场景](tests/fixtures/quota/contexts/budget.md#sc-budget-001) → [额度占用表](tests/fixtures/quota/contexts/budget.md#额度占用budget_hold) → [重试与乱序验收](tests/fixtures/quota/design.md#vt-002) 核对去重是否成立。

新稿由主模板写入 `design_layout: "2"`。无此标记的旧稿按原结构续写和检查，包括[内嵌详设的排序样例](tests/fixtures/sorting/design.md)。如需迁移，保留编号和历史锚点，更新链接，从最早受影响的阶段重新核对并取得确认。

## 按影响面修订

从 1.3.0 起，在修订方案明确后、动笔前，`tech-design-revise` 评估直接影响和上下游依赖。检查范围取决于业务语义、契约、质量约束和验收条件。评估默认自动执行，遇到关键决策、重大风险或超出授权时再请人裁决。改后用实际差异核实范围，发现漏项就扩大复验。

| 级别 | 例子 | 默认验证重点 |
| --- | --- | --- |
| L0 表达 | 改图中文字、排版或错字 | 对照原含义、图中顺序和引用，等价时沿用原确认 |
| L1 局部实现 | 增加普通索引 | 相关查询、排序、写入成本和回滚 |
| L2 上下文 | 调整内部状态流转 | 相关场景、模型、不变量和验收 |
| L3 跨上下文 | 修改事件契约 | 提供方、消费者、兼容性、受影响的端到端推演和独立实施模拟 |
| L4 系统 | 调整系统边界或核心规则 | 全局评估，核心链路推演及独立实施模拟，必要时完整复验 |

例如，预算查询增加索引，核实原有业务语义和交付策略仍成立后，只需重新确认第五阶段。若上线需要新增迁移和回滚步骤，第六阶段也要重新确认。发生跨阶段变更时，可依次确认第 3、5、6 阶段，在第 3 阶段确认后核实第 4 阶段的原架构前提并记录依据。

在 Codex 中可直接选择修订入口并发送以下请求。

```text
$tech-design-revise 只分析 docs/tech-design/quota/ 中撤回事件新增字段的影响。
列出关联消费者、要重新确认的阶段、建议复验项和可沿用的证据。

$tech-design-revise 把预算场景 SC-BUDGET-001 时序图中的参与者显示名从
“预算”改成“预算服务”。按影响面复验，保留草稿。
```

`progress.md` 保存计划、原始确认、依赖核对和基线摘要。`verification.md` 按组记录重新验证、局部复验、沿用证据或不适用。只有历史证据可定位且前提仍成立时才可复用，无法判定的项目须先补足。逐一展示需重新确认的阶段并等待人工答复。详见[影响面评估、表格示例与执行顺序](plugins/tech-design-skills/shared/references/incremental-verification.md)。

### 查看差异与保存基线

`--impact` 只读比较最近一次已保存基线，输出文件、章节、场景、契约、显式关联、验证证据及确认绑定的变化。动笔前另需结合计划中的改动判断影响。结果用于安排复验，语义等价性和隐含依赖由 Skill 结合原始资料核实。

```sh
CHECK="$HOME/.agents/skills/tech-design-write/scripts/design-check.mjs"
DIR=docs/tech-design/quota
node "$CHECK" "$DIR" --impact
```

创作或修订入口在完整确认且自动检查通过后执行 `node "$CHECK" "$DIR" --save-baseline`，在进度末尾追加机器维护的摘要。相同内容重复执行只返回已有编号。摘要保存指纹和引用索引，原文和证据仍需保留可追溯版本。

1.1 和 1.2 旧稿可在改动前直接建立基线，按需补充进度和报告表格。若已经改动并且缺少可核验的旧基线，则从最早失效的阶段依次复查和确认。新旧稿的正式送审均须实际通过下方全量检查。

## 校验与送审

创作和修订会按进度调用同一个校验器，也可用验证入口单独检查。全局软链接用户可在业务项目根目录执行下列命令。原生插件用户可将 `CHECK` 指向插件目录的 `shared/scripts/design-check.mjs`。

```sh
CHECK="$HOME/.agents/skills/tech-design-write/scripts/design-check.mjs"
DIR=docs/tech-design/withdrawal

node "$CHECK" "$DIR" --stage 1
node "$CHECK" "$DIR" --stage 2
node "$CHECK" "$DIR" --context approval
node "$CHECK" "$DIR" --final
```

以上命令均为只读，按进度选择。`--stage N` 要求前序阶段已确认。当前阶段为「待确认」时，检查通过会输出阶段指纹，供收到回复时比对。`--context` 要求前四阶段已确认。`--final` 要求六个阶段的确认均有效，包括本轮所需的重新确认和依赖核对。脚本能核对记录与内容，确认人身份和回复原文需要另行核实。单独运行 `--final` 不更新报告自动区，需要写入最新检查结果时用 `--final --write-report`。脚本检查结构、引用、追溯关系和版本凭据。首次创作按 [V01～V12](plugins/tech-design-skills/shared/references/verification.md) 逐项复核。增量修订只重做相关项，核实其余证据的适用性。`FAIL` 必须修正，`WARN` 逐项说明处理意见。

如果提示复核指纹过期，先对比 PRD、主文档和上下文详设的变化，重查受影响的结论。使用 `--fingerprint` 确认复核前后内容一致，再将实际指纹记入 `verification.md` 的 `checked` 字段。

**只有当前版本实际执行 `--final --submit` 并通过，才能进入「待评审」。** 在「设计中」或「评审修改中」完成六次阶段确认和内容复核、解决送审阻塞项后执行，随后复查落盘结果。

```sh
node "$CHECK" "$DIR" --final --submit && node "$CHECK" "$DIR" --final
```

- **待评审** 表示脚本已写入送审凭据。缺少 Node.js、只做人工复核或只通过阶段检查时，保留草稿或修订状态。
- **评审通过** 需要送审后对当前版本单独作出整体人工技术评审结论，重点核对需求、架构、详设、契约和验收的跨阶段一致性。把结论、版本、指纹和确认依据记在 `verification.md` 中。
- **可实施** 还要求实施阻塞项清零、评审意见处理完毕、当前版本复查有效。需求或契约发生实质变化时，按[变更规则](plugins/tech-design-skills/shared/references/change-management.md)修订、升版并重新送审。

仅要求“准备评审稿”或询问“能否实施”不会推进状态。实际办理时，按需选择以下请求。请将示例中的路径、版本及纪要替换为本次交付的真实材料。

| 操作 | 在 Codex 中选择入口后发送 |
| --- | --- |
| 送审 | **验证**　复核 `docs/tech-design/withdrawal/` 的证据，符合条件就实际送审并复查。 |
| 登记人工评审 | **评审**　依据 `docs/meetings/withdrawal.md` 登记本次人工结论。版本、指纹或适用范围不符时停止登记。 |
| 处理退回意见 | **修订**　按纪要分析影响，按影响面修订，逐个展示需重新确认的阶段并等我确认，全部复验通过后重新送审。 |
| 交付实施 | **验证**　核实当前版本的人工通过依据、意见处置和实施阻塞项。满足条件就办理交付，复查后给出实施入口。 |

其他格式的 Markdown 也能直接进行[技术评审](plugins/tech-design-skills/skills/tech-design-review/references/review.md)或业务验证。结构差异与内容缺口分开报告。缺少版本和证据时，明确列出无法判定的部分。

## 与 Matt Pocock Skills 的完整协同流程

以下按 [Matt Pocock Skills](https://github.com/mattpocock/skills) 1.3.2 的入口说明。两套插件独立安装。Tech Design Skills 负责把需求推进到可实施的规格，后续由你显式选择开发入口。下面的示例使用 Matt 的短名，请在客户端选择对应的 Skill。

```mermaid
flowchart TD
    A["ask-architect<br/>选择下一步"] -.-> D
    G["grill-with-docs<br/>澄清业务规则"] --> B["PRD 或已确认规格"]
    B --> D["tech-design-write<br/>当前阶段创作与校验"]
    X["research / prototype<br/>按需验证假设"] -.-> D
    D --> P{"本阶段人工确认"}
    P -->|需修改| M["修改当前阶段并复查"]
    M --> P
    P -->|第 1～5 阶段确认后进入下一阶段| D
    P -->|第 6 阶段已确认| V["tech-design-verify<br/>证据与验收"]
    D -.按需.-> R["tech-design-review<br/>独立预审"] -.建议.-> H
    V -->|实际送审成功| H{"整体人工技术评审"}
    H -->|退回| C["tech-design-revise<br/>修订与复验"]
    C --> P
    H -->|通过| S["清除实施阻塞并复核<br/>可实施"]
    S -->|单次交付| I["implement"]
    S -->|多项交付| T["to-tickets<br/>确认拆分与依赖"]
    T --> J["implement-spec"]
    I --> Q["tdd<br/>分步实现与测试"]
    J --> Q
    Q --> Z["code-review<br/>对照基准提交和规格"]
    classDef design fill:#e6f1ff,stroke:#4075ae,color:#13385a
    classDef upstream fill:#f4ecff,stroke:#8762b2,color:#402562
    classDef decision fill:#e4f6ec,stroke:#398358,color:#19492e
    class A,D,M,V,R,C design
    class G,X,I,T,J,Q,Z upstream
    class P,H,S decision
```

### 1. 约定项目资料，澄清需求

首次在目标仓库使用 Matt 的工作流时，先用 `setup-matt-pocock-skills` 确认工单位置、项目术语表和架构决策记录（ADR）的约定。工单也可保存在本地 Markdown。不了解 Matt 的入口时用 `ask-matt`，需要判断技术设计进度时用 `ask-architect`。

需求还有分歧时，用 `grill-with-docs` 结合 `grilling` 和 `domain-modeling` 澄清业务语言和关键决定。已有 PRD 或 `to-spec` 规格可以直接作为输入。只有想法时先澄清，再按需用 `to-spec` 汇总已达成的共识。它会向已配置的工单系统发布规格，调用前确认发布范围。

```text
$grill-with-docs 对照差旅 PRD 和现有代码，澄清“撤回生效”和“待办关闭”的含义。
撤回与审批并发时如何裁决？待办服务不可用时员工看到什么？
把已确认的术语和待决的业务规则分开记录。
```

### 2. 创作、验证与人工评审

1. 用 `tech-design-write` 逐阶段写入。每次展示一个阶段，取得人工确认再继续。选型依赖外部事实时用 `research` 核实。需要实验且已获授权时，用 `prototype` 验证关键假设，将适用范围、证据和未解决风险写回设计。
2. 用 `tech-design-verify` 复核需求覆盖和验收证据。创作时已完成复核且已取得六次确认，可直接要求送审。想挑战方案时，建议在新会话用 `tech-design-review` 做全稿、专项或版本差异评审。AI 意见供人工评审参考。
3. 按[送审流程](#校验与送审)取得当前版本的人工结论。退回或 PRD 变更时，用 `tech-design-revise` 追踪到受影响的场景、契约、图和断言，只修订受影响的部分，按计划复验、重新确认并送审。
4. 获得人工通过且处理完阻塞项后，交给 `tech-design-verify` 办理实施交付。达到「可实施」时，交接 `design.md` 路径、版本、非目标、不可违反的约束、相关上下文、契约和验证编号。下游直接读这一版，省去再写一份 `to-spec` 规格。

### 3. 根据交付规模选择实施方式

#### 一次可以完成的变更 → implement

适合能在一次开发会话内完成并独立验收的变更。`implement` 会在当前分支提交代码，开始前确认所在分支。它会在约定的测试入口使用 `tdd`，完成后调用 `code-review`。

```text
$implement 按 docs/tech-design/sorting/design.md 的可实施版本 1.0 实现列表稳定排序。
先确认版本和验证报告，记录实现前的提交。通过公开查询接口测试同一时间的排序、
跨页不重不漏和本人可见性。按设计保留分页协议。评审时对照实现前的提交和这份规格。
```

#### 多项可独立验收的工作 → to-tickets → implement-spec

先让 `to-tickets` 按端到端业务结果拆分。设计按上下文组织，一张工单可以跨多个上下文。让每张工单引用相关场景、契约和验证编号，标出真实的阻塞关系。

```text
$to-tickets 以 docs/tech-design/withdrawal/design.md 的可实施版本 1.0 为依据拆单。
每张工单写出用户能观察到的结果、对应的 SC / CT / VT 编号和前置依赖。
请先展示拆分方案，等我确认再写入已配置的工单系统。
```

确认并创建工单后，确保新工作树能够读到对应版本的设计和依赖资料。将规格与工单引用一起交给 `implement-spec`，由它在集成分支按依赖推进，独立工单可并行开发。该入口会依项目工作流合并改动、处理工单或创建 PR，启动前确认允许执行的操作。

```text
$implement-spec 根据 docs/tech-design/withdrawal/design.md 版本 1.0
和 .scratch/withdrawal/issues/ 下已确认的工单实施。按依赖安排顺序，
集成后对照 VT-001 至 VT-003 复核权限、并发裁决和待办故障恢复。
```

### 4. 核对代码与规格，处理新的业务取舍

两条路径都可用 `tdd` 从公开入口验证可观察行为。把实现前的提交 SHA 和规格路径交给 `code-review`，分别检查工程质量与设计符合度。`tech-design-review` 评审技术方案，`code-review` 检查代码变更。

```text
$code-review 对照实现前提交 <SHA> 和 docs/tech-design/withdrawal/design.md 的已交付版本，
检查撤回与审批竞争、重复投递和故障恢复。按验证编号说明证据和未覆盖的风险。
```

代码偏离已决契约时，补测试并修正实现。如果发现原规格缺失业务裁决，先用 `tech-design-revise` 列出影响，请产品确认。实质变更走新版送审、评审和交付流程，再更新受影响的工单及测试。

### 5. 交付与复盘（可选）

团队走拉取请求流程时，可用 `pr` 撰写说明，引用设计版本、关联工单、验证结果及回滚条件。用 `retro` 复盘实施中反复查找的资料、容易误解的契约和测试环境缺口。需要修改已通过设计的事项交回 `tech-design-revise`，并保留原始依据。

## 在本仓库验证

从本仓库根目录执行。测试使用 Node.js 内置模块，构建 ZIP 另外需要 Python 3 标准库。发布包只包含市场清单和完整插件，测试、样例与设计记录保留在源码仓库。

```sh
node --test tests/*.test.mjs
node scripts/design-check.mjs tests/fixtures/quota --final
node scripts/design-check.mjs tests/fixtures/withdrawal --final
node scripts/design-check.mjs tests/fixtures/sorting --final
python3 scripts/package-plugin.py
```

[额度样例](tests/fixtures/quota/design.md)使用六章主稿、七章详设。运行 `node --test tests/impact.test.mjs` 可在隔离副本中复现建立基线、影响分析、按需确认和送审。旧版[撤回样例](tests/fixtures/withdrawal/design.md)与额度样例处于「设计中」，[排序样例](tests/fixtures/sorting/design.md)处于「待评审」。三者均使用模拟阶段确认，均未取得人工评审结论。上面的实施提示词演示实际项目通过评审后的用法。

更多资料见[入口与权限](plugins/tech-design-skills/shared/references/workflow.md)、[文件格式和命令](plugins/tech-design-skills/shared/references/schema.md)、[设计共识](docs/skill-design.md)、[术语表](GLOSSARY.md)和[验收记录](docs/acceptance.md)。

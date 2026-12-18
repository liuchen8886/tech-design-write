# tech-design-write

把 PRD 和项目现状逐步写成一份可评审的系统技术设计。**评审通过、实施阻塞项清零后，AI 直接按同一份 Markdown 规格开发。**

一次设计覆盖一项能独立评审的业务交付。新系统先划定能力和边界，存量变更先查代码、测试和历史决策，再说明哪些沿用、哪些改动、影响谁。

[查看跨上下文样例](tests/fixtures/withdrawal/design.md) · [查看简单变更样例](tests/fixtures/sorting/design.md) · [与 Matt Pocock Skills 协同](#与-matt-pocock-skills-协同) · [下载 Skill 安装包](dist/tech-design-write.zip)

## 快速开始

### 安装到 Codex

下载 [tech-design-write.zip](dist/tech-design-write.zip)。压缩包已包含 `tech-design-write/` 目录。在**要做技术设计的项目根目录**执行以下命令，按实际下载位置调整路径。

```sh
mkdir -p .agents/skills
unzip "$HOME/Downloads/tech-design-write.zip" -d .agents/skills
node .agents/skills/tech-design-write/scripts/design-check.mjs --help
```

需要在多个项目中使用时，可改为解压到 `$HOME/.agents/skills/`。两种位置选一处即可。参见 [Codex 的 Skill 加载规则](https://learn.chatgpt.com/docs/build-skills)。校验器使用 Node.js 18.3+ 内置模块，无需安装 npm 依赖或其他 Skill。

### 从一项需求开始

在 Codex 中选择 `$tech-design-write`，给出 PRD 路径和本次交付范围。下面以差旅申请撤回为例，先做两阶段，方便查看过程。

```text
$tech-design-write 根据 docs/prd/travel.md 和现有审批、待办模块，
为“差旅申请撤回”编写技术设计，保存到 docs/tech-design/withdrawal/。
先完成第 1、2 阶段。逐条核对 PRD，列出还需要产品确认的业务规则，然后暂停。
```

PRD 格式不限。已有验收编号会沿用，缺少编号时会建立原文引用。只有口头需求时，先确认目标、范围和验收结果。未指定暂停点时，每阶段核对 PRD 并保存进度，遇到关键决策或冲突只暂停受影响的部分。

后续可以在新会话中指向同一目录。以下请求可分别使用。

| 目的 | 示例提示词 |
| --- | --- |
| 续写 | `$tech-design-write 继续 docs/tech-design/withdrawal/，先核对进度和最新 PRD，满足条件后送审。` |
| 修订 | `$tech-design-write PRD 中 ACC-0003 的关闭时限改了。修订撤回设计，检查事件消费、告警和验收场景。` |
| 只读验证 | `$tech-design-write 只读检查 docs/tech-design/withdrawal/，报告需求遗漏和实施歧义，不改文件。` |
| 处理评审意见 | `$tech-design-write 依据评审纪要逐条修订撤回设计，保留处理依据，复查后重新送审。` |

## 从业务需求到技术评审

| 阶段 | 这一步要回答的问题 |
| --- | --- |
| 1. 需求与现状 | 谁要达成什么结果？已有实现、约束、非目标和验收依据是什么？ |
| 2. 业务架构与行为 | 哪些是用户操作，哪些是必要的支撑用例？状态如何变化，失败或并发时用户看到什么？ |
| 3. 领域与系统上下文 | 哪个限界上下文拥有规则和数据？系统之间依赖什么契约？ |
| 4. 技术架构与选型 | 仓库、模块、运行链路和数据如何组织？关键方案为何能满足性能、稳定性和扩展性要求？ |
| 5. 详细设计 | 各上下文如何逐场景处理接口、存储、事件和异常？哪些契约需要共享？ |
| 6. 整体验证 | 每条需求能否追溯到可观察的验证结果？上线、回滚、监控和故障恢复是否可行？ |

用 DDD 战略设计明确职责和边界，代码可以按项目需要选择战术模式。**先按限界上下文拆分详设，再在上下文内逐场景推进。** 共享契约由提供方维护一份，其他场景引用。业务指标、系统指标和质量约束贯穿各阶段。

详细设计优先[按问题选择 UML 图](references/diagrams.md#详设选图)。例如，用[审批时序图](tests/fixtures/withdrawal/contexts/approval.md#sc-approval-002)看撤回与审批竞争时谁先提交，用[待办状态机图](tests/fixtures/withdrawal/contexts/todo.md#sc-todo-001)看重复投递能否改变关闭结果。正文只补充图外的约束、例外和验证入口。

### 评审时从哪里读

默认每项交付放在 `docs/tech-design/<feature-slug>/`。简单的单上下文变更可以像[列表稳定排序](tests/fixtures/sorting/design.md)一样，将详设写在主文档中。

| 文件 | 读者和用途 |
| --- | --- |
| [design.md](tests/fixtures/withdrawal/design.md) | 评审人与实施者从这里看范围、架构、关键决策、契约索引和验证场景 |
| [contexts/approval.md](tests/fixtures/withdrawal/contexts/approval.md)、[contexts/todo.md](tests/fixtures/withdrawal/contexts/todo.md) | 分别查看审批和待办的场景、状态、数据及失败处理 |
| [verification.md](tests/fixtures/withdrawal/verification.md) | 逐条核对需求追溯、内容复核证据、自动校验结果和人工评审记录 |
| [progress.md](tests/fixtures/withdrawal/progress.md) | 续写时恢复进度，定位待决问题、受影响范围和下一步 |

例如，[撤回需求 ACC-0003](tests/fixtures/withdrawal/prd.md) 要求待办故障时仍能撤回。评审人可以沿着[审批发布撤回事件](tests/fixtures/withdrawal/contexts/approval.md#sc-approval-003) → [待办重试与去重](tests/fixtures/withdrawal/contexts/todo.md#sc-todo-001) → [故障恢复验证 VT-003](tests/fixtures/withdrawal/design.md#vt-003) 检查方案。如果 PRD 没有约定撤回与审批同时发生时谁赢，Skill 会先请产品确认这条规则。

## 校验与送审

通常由 Skill 执行校验。以下命令适用于项目级安装，在目标项目根目录运行。`DIR` 指向设计目录，`--context` 使用上下文短名。个人安装时，将 `CHECK` 的值改为 `"$HOME/.agents/skills/tech-design-write/scripts/design-check.mjs"`。

```sh
CHECK=.agents/skills/tech-design-write/scripts/design-check.mjs
DIR=docs/tech-design/withdrawal

node "$CHECK" "$DIR" --stage 2
node "$CHECK" "$DIR" --context approval
node "$CHECK" "$DIR" --final
```

以上命令均为只读，按进度选用。脚本检查结构、引用、追溯关系和版本凭据。业务语义需要按 [V01～V12](references/verification.md) 逐项复核并记录证据。`FAIL` 必须修正，`WARN` 逐项说明处理意见。

如果提示复核指纹过期，先对比 PRD、主文档和上下文详设的变化，重查受影响的结论。使用 `--fingerprint` 确认复核前后内容一致，再将实际指纹记入 `verification.md` 的 `checked` 字段。

**只有当前版本实际执行 `--final --submit` 并通过，才能进入「待评审」。** 在「设计中」或「评审修改中」完成内容复核、解决送审阻塞项后执行，随后复查落盘结果。

```sh
node "$CHECK" "$DIR" --final --submit && node "$CHECK" "$DIR" --final
```

- **待评审** 表示脚本已写入送审凭据。缺少 Node.js、只做人工复核或只通过阶段检查时，保留草稿或修订状态。
- **评审通过** 需要人明确确认当前版本，或有对应的正式评审记录。把结论、版本、指纹和确认依据记在 `verification.md` 中。
- **可实施** 还要求实施阻塞项清零、评审意见处理完毕、当前版本复查有效。需求或契约发生实质变化时，按[变更规则](references/change-management.md)修订、升版并重新送审。

## 与 Matt Pocock Skills 协同

下面的建议基于 [Matt Pocock Skills 1.3.2](https://github.com/mattpocock/skills/tree/dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf/skills/engineering)。按[上游说明](https://github.com/mattpocock/skills)安装后，首次在目标仓库使用时，先显式选择 `setup-matt-pocock-skills`，约定术语表、架构决策记录（ADR）和工单位置。工单也可以保存在本地 Markdown 中。

**需求尚有分歧时**，先用 `grill-with-docs` 澄清关键业务规则。它结合 `grilling` 和 `domain-modeling`，将已确认的术语写入项目术语表，重大长期决策按需记入 ADR。已有 PRD 或 `to-spec` 产物时可直接交给 `tech-design-write`。选型依赖外部证据时，可用 `research` 核实。

```text
$grill-with-docs 对照差旅 PRD 和现有代码，澄清“撤回生效”和“待办关闭”的含义。
撤回与审批并发时如何裁决？待办服务不可用时员工看到什么？
把已确认的术语和待决的业务规则分开记录。
```

**设计达到「可实施」后**，将 `design.md` 的路径、版本、相关上下文、契约和验证编号交给下游。沿用这份规格，无需再跑 `to-spec`。以下示例中的 Skill 请在客户端显式选择，按项目实际版本替换示例路径和编号。

### 一次可以完成的变更 → implement

适合能在一次开发会话内完成并独立验收的变更。`implement` 会在当前分支提交代码，开始前确认所在分支。它会在约定的测试入口使用 `tdd`，完成后调用 `code-review`。

```text
$implement 按 docs/tech-design/sorting/design.md 的可实施版本 1.0 实现列表稳定排序。
先确认版本和验证报告，记录实现前的提交。通过公开查询接口测试同一时间的排序、
跨页不重不漏和本人可见性。按设计保留分页协议。评审时对照实现前的提交和这份规格。
```

### 多项可独立验收的工作 → to-tickets → implement-spec

先让 `to-tickets` 按端到端业务结果拆分。设计按上下文组织，一张工单可以跨多个上下文。让每张工单引用相关场景、契约和验证编号，标出真实的阻塞关系。

```text
$to-tickets 以 docs/tech-design/withdrawal/design.md 的可实施版本 1.0 为依据拆单。
每张工单写出用户能观察到的结果、对应的 SC / CT / VT 编号和前置依赖。
请先展示拆分方案，等我确认再写入已配置的工单系统。
```

确认并创建工单后，确保新工作树能够读到对应版本的设计和依赖资料。将规格与工单引用一起交给 `implement-spec`，由它在集成分支按依赖推进，独立工单可并行开发。

```text
$implement-spec 根据 docs/tech-design/withdrawal/design.md 版本 1.0
和 .scratch/withdrawal/issues/ 下已确认的工单实施。按依赖安排顺序，
集成后对照 VT-001 至 VT-003 复核权限、并发裁决和待办故障恢复。
```

两条路径都可以单独用 `code-review` 复查。提供实现前的提交 SHA 和规格路径，分别检查代码规范与设计符合度。如果实现时发现新的业务取舍，先回到 `tech-design-write` 修订受影响的设计。

## 在本仓库验证

以下命令从本仓库根目录运行。安装包仅包含运行所需文件，测试与样例随源码提供。

```sh
node --test tests/*.test.mjs
node scripts/design-check.mjs tests/fixtures/withdrawal --final
node scripts/design-check.mjs tests/fixtures/sorting --final
```

撤回样例处于「设计中」，排序样例处于「待评审」。两者均未取得人工评审结论。上面的实施提示词演示项目通过评审后的用法。

更多资料见 [Skill 入口](SKILL.md)、[文件格式与校验命令](references/schema.md)、[设计共识](docs/skill-design.md)、[术语表](GLOSSARY.md)和[验收记录](docs/acceptance.md)。

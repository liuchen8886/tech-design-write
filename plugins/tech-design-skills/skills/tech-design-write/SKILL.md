---
name: tech-design-write
description: 根据 PRD、已确认需求或已有规格，新建或续写供技术评审和 AI 实施的系统技术设计。六阶段渐进创作，支持仅完成指定阶段及写完送审。变更现有方案、单独评审或仅验证分别使用修订、评审、验证入口。
---

# 技术设计创作

一次处理一项可独立评审的业务交付，覆盖其前端、服务和异步任务。按用户要求限定阶段、范围和目录。普通技术咨询只讨论，不建文件。插件内链接从本文件的真实目录解析，软链接安装时先跟随链接。共享资源位于 `../../shared/`，业务文档留在目标项目。

## 找到起点

- 先读[文件与编号约定](../../shared/references/schema.md)。沿用用户指定位置和项目约定，缺省为 `docs/tech-design/<feature-slug>/`。已有 `to-spec` 或其他规格可以作为需求来源。
- 新建时从阶段 1 开始，按[主文档](../../shared/assets/templates/design.md)、[进度](../../shared/assets/templates/progress.md)、[验证报告](../../shared/assets/templates/verification.md)创建骨架，随阶段逐步展开。不要覆盖已有设计。
- 续写时按[恢复规则](../../shared/references/change-management.md)核实进度、PRD 原文、最新代码和已决记录。先解决已发现的依赖变化。既有基线有实质变动时指出影响，按用户的修订范围处理。仅分析、正式修订或验证等请求遵从[入口与权限](../../shared/references/workflow.md)，不重新生成全文。

## 每一步怎么推进

1. 从当前需求、角色与成功条件开始。先查代码、测试、项目术语表、ADR、历史设计和外部权威资料。区分事实、推导、建议、已确认决策。已有可用依据直接引用。没有成文 PRD 时，先整理并确认最小需求基线。跨交付的决定和已澄清的术语按[项目记录规则](../../shared/references/change-management.md#决策应当写在哪里)维护。
2. 只展开当前步骤，逐步写入文件。允许推导有依据的必要支撑功能。会改变业务结果的未决规则、冲突、数据权属、跨系统契约、不可逆迁移、长期技术投入或重大取舍，按[访谈方法](../../shared/references/discovery.md)集中询问本轮前提已明确的问题，给出推荐和代价。只暂停依赖部分，继续独立工作。局部可逆选择写明原因即可。
3. **每个阶段和关键场景结束时**，回读需求原文，逐条查覆盖、遗漏、越界、冲突、留到哪一步，以及新增设计的依据。把结论和引用写入 `progress.md`，未决事项逐项登记。按[校验流程](../../shared/references/verification.md)实际执行本阶段检查并修正问题。向用户简述成果、核对结果和下一步。没有关键分歧就继续，用户限定的阶段完成后停下。
4. 贯穿各阶段使用[质量属性指南](../../shared/references/quality-attributes.md)，从指标、容量和失败后果推导技术选择。画图时读[图表规范](../../shared/references/diagrams.md)。按变化、风险决定完整设计、增量设计、引用复用或说明不适用。量化数据标来源和假设。

## 六阶段与完成判据

| 阶段 | 当前需要读的指南与完成条件 |
| --- | --- |
| 1 | [需求理解与现状分析](../../shared/references/discovery.md)。界定目标、范围、非目标、约束、需求来源和验收结果。新系统明确前提，存量系统解释代码现状与变更影响 |
| 2 | [业务架构与行为](../../shared/references/business-design.md)。外显与隐含支撑用例可回查，主路径、异常、状态、非法转换和竞争结果有依据或已登记缺口 |
| 3 | [领域与系统上下文](../../shared/references/domain-design.md)。统一语言、子域、限界上下文、映射关系、数据权属和系统依赖明确。必须解释业务一致性与事件含义，代码可自行选择战术模式 |
| 4 | [技术架构与选型](../../shared/references/architecture-design.md)。仓库、包、依赖方向、运行链路、数据归属与协作责任落实。每个核心难点由反例引出，真实选项有取舍、正确性依据和验证方案 |
| 5 | [按上下文详细设计](../../shared/references/detailed-design.md)。用[详设模板](../../shared/assets/templates/context.md)逐场景推演，按[图表规范](../../shared/references/diagrams.md)优先用 UML 图讲清复杂交互、状态、分支和结构。正文只补充图外信息。共享定义一处维护。涉及存储读[数据指南](../../shared/references/data-design.md)，涉及接口或事件读[契约指南](../../shared/references/contract-design.md)。逐个上下文复核后，对齐端到端成功条件、冲突与恢复责任 |
| 6 | [整体验证](../../shared/references/verification.md)。完成双向追溯、V01～V12、场景推演、上线与回滚。跨上下文或高风险设计做独立 AI 实施模拟。记录实际证据和剩余问题，按下方条件送审 |

## 完稿与交付

- 每阶段复用同一套[验证与送审规则](../../shared/references/verification.md)，无需用户另行调用验证入口。请求只是写评审稿时完成复核、报告送审条件并保留草稿。跨上下文或高风险场景缺少独立环境时，按指南说明替代方法与局限。
- 明确要求送审且条件具备时，实际执行 `--final --submit`，成功后再次 `--final`。未执行、执行失败或只有局部通过均不能进入待评审。禁止手填凭据或自行批准。
- 给出入口、版本、状态、需求覆盖、验证结果与遗留项。按[交接规则](../../shared/references/workflow.md#交接实施)说明后续选项。可用 `grilling`、`domain-modeling` 和 `research` 辅助澄清与选型，仅在授权实验时使用原型。

---
name: tech-design-revise
description: 分析已有技术设计因 PRD、验收条件、架构约束、外部契约变化或评审意见产生的影响。在修订方案明确后评估影响面，按需局部复验、沿用有效证据，支持只读评估及按要求重新送审。
---

# 技术设计修订

依据[入口与权限](../../shared/references/workflow.md)和[变更规则](../../shared/references/change-management.md)定位同一项交付。插件内链接从本文件的真实目录解析，软链接安装时先跟随链接。共享资源位于 `../../shared/`，业务文档留在目标项目。

## 明确修订方案

“分析影响、给修改建议、比较版本”均只读，不能写进度、报告或改变状态。新交付转入新建设计。按[组织规范](../../shared/references/document-organization.md#旧稿与确认)保护旧编号、显式锚点和原有链接。对旧版及外部稿保留原格式，未经请求不迁移。

1. 记录基线、当前状态与版本，优先取原始快照、原评审版本或仓库历史与新材料逐项对照。同一编号也要比较角色、条件、行为、时限、结果及例外。缺少旧内容则标注无法确认的差异，指纹无法代替语义比较。
2. 明确要解决的问题、修订对象、建议方案及新旧预期。原请求已明确时直接评估。
3. 处理评审意见时引用原始意见轮次和编号。区分已确认结论和 AI 建议。采纳、部分采纳、暂缓、不采纳分别说明依据。出现业务裁决、已确认决定或 ADR 冲突时，给选项、代价和建议，只暂停相关部分。

## 评估影响面与安排验证

在方案明确后、改稿前读[增量验证规则](../../shared/references/incremental-verification.md)，先运行只读 `--impact`。结合计划差异追溯上下游及反向引用。按 L0～L4 说明风险、受影响的阶段和对象、计划验证的 V 项、可沿用的证据与理由。仅分析时到此结束。已获修订授权且方案明确时直接推进，无需为评估另设审批。重大风险、超出授权或新决策先处理相关阻塞。

## 按计划修订

1. 按[基线规则](../../shared/references/incremental-verification.md#建立可比较的基线)检查原始依据及历史。获准写入且原版完整时先保存基线。按[版本规则](../../shared/references/change-management.md#版本与指纹)处理状态与版本，在 `progress.md` 记录计划与评审意见处置。缺基线且不能核实原稿时，按原有严格流程复查。
2. 仅改当前受影响的章节与引用。按[详设方法](../../shared/references/detailed-design.md)追查受影响场景，核对相关[图](../../shared/references/diagrams.md)、[契约](../../shared/references/contract-design.md)、[数据](../../shared/references/data-design.md)和[质量属性](../../shared/references/quality-attributes.md)。改后用 `--impact` 对照实际差异，超出计划就重新评估。
3. 按[记录与执行](../../shared/references/incremental-verification.md#记录与执行)复验。只对实质受影响的阶段按顺序执行[人工确认](../../shared/references/verification.md#阶段人工确认)，每次展示并等待。沿用阶段核实原确认和依赖。L0 核实语义等价即可。受影响的上下文单独检查，未受影响部分引用原证据。复核 V 项和变更相关推演后再更新 `checked`。
4. [最终检查](../../shared/references/verification.md#最终检查)仍要实际通过。仅按明确请求重新送审，实质变更须重新整体人工评审。报告差异、已执行及沿用项、依据、待决事项和当前状态。

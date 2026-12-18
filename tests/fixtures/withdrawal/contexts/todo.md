---
document_type: context
context_id: BC-TODO
---

# 待办

## 职责与业务规则

负责列表可见性。审批状态以审批服务为准，关闭工作项无法改变申请终态。

## 场景详设

### SC-TODO-001

UC-003 收到[撤回事件](approval.md#ct-approval-001)后，按申请编号查找待办。已有工作项如何处理首次与重复投递？

```mermaid
stateDiagram-v2
    state "未关闭" as Open
    state "已关闭（撤回）" as Withdrawn
    state "已关闭（通过）" as Approved
    Open --> Withdrawn : 首次撤回 / 记关闭时间
    Withdrawn --> Withdrawn : 重投 / 直接确认
    Approved --> Approved : 收到撤回 / 保留并告警
```

首次关闭在事务提交后确认消息。工作项暂缺时延迟重试。两种已关闭状态都保留首次关闭时间。

## 共享模型、状态与数据

工作项表的申请 UUID 非空且唯一，状态非空。图中的两种关闭结果由可空的关闭原因枚举区分，本次新增撤回取值。关闭时间为可空 UTC 时间戳。

## 接口与事件

消费者无需读取审批库。消息缺少必要字段时隔离并告警，修复后重放。

## 核心难点、质量约束与验证

队列恢复后自动续消费，监测最旧待处理事件年龄。按 [VT-003](../design.md#vt-003) 在提交后、确认前中断，重投后核对关闭时间。

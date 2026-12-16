# 我的申请列表排序

员工反映同一秒提交的多笔差旅单在刷新页面时顺序不稳定。ACC-0011 要求提交时间倒序，相同时间按单号数值倒序。在记录不变时，连续翻页不漏单、不重复。保留本人可见范围、返回字段和分页协议。

## 现有工程摘录

页面复用申请模块的 GET /my/requests 接口，每页 20 条，按页号查询。单号是不可变的唯一 bigint，提交时间均非空。现有 PostgreSQL 索引为 `(employee_id, submitted_at DESC, request_id DESC)`。每位员工最多 500 条记录。应用只需调整这个列表的读路径。

```sql
SELECT request_id, submitted_at, amount
FROM travel_request
WHERE employee_id = $1
ORDER BY submitted_at DESC
LIMIT 20 OFFSET $2;
```

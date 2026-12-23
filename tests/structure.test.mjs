import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { inspect } from '../plugins/tech-design-skills/shared/scripts/check-design.mjs'
import { simulateConfirmations } from './stage-fixture.mjs'

const fixture = new URL('fixtures/withdrawal/', import.meta.url)
const template = name => readFileSync(new URL('../plugins/tech-design-skills/shared/assets/templates/' + name, import.meta.url), 'utf8')

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'check-structure-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(fixture, dir, { recursive: true })
  const save = (name, body) => writeFileSync(join(dir, name), body)
  function edit(name, pattern, replacement) {
    const old = readFileSync(join(dir, name), 'utf8')
    const next = old.replace(pattern, replacement)
    assert.ok(old !== next, '测试样例未命中 ' + pattern)
    save(name, next)
  }
  const drop = name => rmSync(join(dir, name), { recursive: true })
  const check = (stage = 6, context) => inspect(dir, { stage, context, final: false })
  return { dir, save, edit, drop, check }
}

test('双上下文、多场景追溯通过阶段 1–6 及局部检查', t => {
  const { check } = workspace(t)
  for (let stage = 1; stage <= 6; stage++) assert.deepEqual(check(stage).errors, [])
  for (const context of ['approval', 'BC-TODO']) assert.deepEqual(check(5, context).errors, [])
  assert.match(check(5, 'unknown').errors.join(), /未知上下文/)
})

test('阶段四允许规划中的详设文件与未填写的追溯，阶段五需要实际详设', t => {
  const { save, edit, drop, check } = workspace(t)
  drop('contexts')
  save('verification.md', template('verification.md'))
  edit('progress.md', /^\| BC-.*\n/gm, '')
  edit('progress.md', /^\| ([56]) \| 已完成 .+$/gm, '| $1 | 未设计 | 未校验 |')
  assert.deepEqual(check(4).errors, [])
  assert.match(check(5).errors.join(), /contexts\/approval.md/)
})

test('局部检查允许独立上下文未完成，整阶段会发现缺失文件', t => {
  const { edit, drop, check } = workspace(t)
  edit('progress.md', /^\| BC-TODO .*$/m, '| BC-TODO | 未设计 | 待审批事件方案确认 |')
  drop('contexts/todo.md')
  assert.deepEqual(check(5, 'approval').errors, [])
  assert.match(check(5, 'todo').errors.join(), /todo\.md/)
  assert.match(check(5).errors.join(), /todo\.md/)
})

test('前置阶段未设计或部分完成时均不可越过，允许复查本阶段', t => {
  const { edit, check } = workspace(t)
  edit('progress.md', /^\| 3 \| 已完成 .+$/m, '| 3 | 未设计 | 未校验 |')
  assert.match(check(4).errors.join(), /阶段 3/)
  edit('progress.md', '3 | 未设计 | 未校验', '3 | 部分完成 | 审批已明确，待办职责待确认')
  assert.match(check(4).errors.join(), /阶段 3.*人工确认/)
  assert.deepEqual(check(3).errors, [])
  assert.match(check(3).warnings.join(), /阶段 3/)
})

const design = 'design.md', report = 'verification.md', approval = 'contexts/approval.md'
for (const [title, file, from, to, diagnostic] of [
  ['验收编号在 PRD 中不存在', 'prd.md', 'ACC-0001', 'ACC-0999', /ACC-0001.*原文/],
  ['用例编号重复', design, 'UC-002 | 支撑', 'UC-001 | 支撑', /重复定义 UC-001/],
  ['用例类型误填', design, 'UC-002 | 支撑', 'UC-002 | 技术', /UC-002.*外显/],
  ['需求未登记', design, '自动关闭及失败恢复 | ACC-0003', '自动关闭及失败恢复 | REQ-009', /UC-003.*REQ-009/],
  ['需求漏映射', design, /^\| UC-001 .*\n/m, '', /ACC-0001 缺少用例/],
  ['缺必要列', design, '用例 | 类型 | 场景目标', '用例 | 分类 | 场景目标', /用例 类型 场景目标/],
  ['重复场景定义', approval, '### SC-APPROVAL-002', '### SC-APPROVAL-001', /重复定义 SC-APPROVAL-001/],
  ['重复验证定义', design, '#### VT-003', '#### VT-002', /重复定义 VT-002/],
  ['空场景', approval, /UC-001 收到本人撤回.+/, '<!-- 只有注释 -->', /SC-APPROVAL-001 缺少正文/],
  ['契约提供方不符', design, '集成事件 | BC-APPROVAL', '集成事件 | BC-TODO', /CT-APPROVAL-001 提供方/],
  ['契约使用方不明', design, 'BC-TODO | [事件]', 'BC-UNKNOWN | [事件]', /使用方 BC-UNKNOWN/],
  ['定义链接指向其他有效章节', design, '#ct-approval-001', '#sc-approval-001', /定义应链接到/],
  ['契约定义缺失', approval, '### CT-APPROVAL-001', '### 撤回事件', /CT-APPROVAL-001 缺少定义/],
  ['跨上下文链接缺契约索引', design, /^\| CT-APPROVAL-001 .*\n/m, '', /索引.*BC-TODO/],
  ['追溯的用例和需求错配', report, 'ACC-0002 | UC-002', 'ACC-0002 | UC-001', /ACC-0002.*UC-001/],
  ['追溯的上下文和场景错配', report, 'BC-TODO | SC-TODO-001', 'BC-APPROVAL | SC-TODO-001', /BC-APPROVAL.*SC-TODO-001/],
  ['验证编号不存在', report, 'SC-TODO-001 | VT-003', 'SC-TODO-001 | VT-099', /未定义.*VT-099/],
  ['同一需求漏掉下游场景', report, /^\| ACC-0003 .*SC-TODO-001.*\n/m, '', /SC-TODO-001 缺少需求追溯/],
  ['验证场景漏追溯', report, 'SC-APPROVAL-001 | VT-001', 'SC-APPROVAL-001 | VT-002', /VT-001 缺少需求追溯/],
  ['缺少裁剪依据', design, /^\| 状态机 \| .*$/m, '| 状态机 | 不适用 |  |', /裁剪方式或依据无效 状态机/],
]) {
  test(title, t => {
    const { edit, check } = workspace(t)
    edit(file, from, to)
    assert.match(check().errors.join('\n'), diagnostic)
  })
}

test('兼容旧版单上下文内嵌需求、本文详设与外部查询契约，追溯两条需求', t => {
  const { dir, save, edit, drop, check } = workspace(t)
  drop('contexts')
  drop('prd.md')
  const add = (input, key, rows) => {
    const header = new RegExp('^\\| ' + key + ' .*\\n\\| ---.*$', 'm')
    assert.match(input, header)
    return input.replace(header, '$&\n' + rows)
  }
  let body = template(design).replace('{{slug}}', 'sort').replace('{{系统或功能}}', '差旅申请列表稳定排序')
    .replace(/^design_layout:.*\n/m, '').replace(/## 上下文详细设计与实施规范[\s\S]*?### 跨上下文契约索引/,'### 契约索引')
    .replace(/^\{\{本设计[\s\S]*?(?=## 需求基线)/m,'')
  body = add(body, '依据', '| 产品确认 | 内嵌 |')
  body = add(body, '需求', '| REQ-001 | 产品确认 | 最近提交的申请排在顶部 |\n| REQ-002 | 产品确认 | 同时提交时按编号降序 |')
  body = add(body, '质量约束', '| NFR-001 | 复用分页索引 | 比较查询计划 |')
  body = add(body, '用例', '| UC-001 | 外显 | 员工浏览本人的申请 | REQ-001，REQ-002 |')
  body = add(body, '上下文', '| BC-TRAVEL-LIST | 申请列表 | 本文 |')
  body = add(body, '契约', '| CT-TRAVEL-LIST-001 | 查询 | BC-TRAVEL-LIST | 外部 | [列表](#ct-travel-list-001) |')
  body = add(body, '维度', '业务架构 用例图 状态机 领域边界 系统上下文 开发架构 运行架构 数据模型 接口与事件 技术难点 非功能性需求 上线与回滚'
    .split(' ').map(k => '| ' + k + ' | 引用复用 | 沿用列表查询的权限、分页和回滚机制 |').join('\n'))
  save(design, body + `
## 场景详设
### SC-TRAVEL-LIST-001
员工打开列表，按本人身份过滤后依次按提交时间、申请编号降序，使用原有复合索引。
### CT-TRAVEL-LIST-001
GET /applications 返回按上述顺序排列的申请，沿用现有分页结构。
#### VT-001
插入三条申请，最后两条同时提交。预期最新两条在前且编号大的优先。
`)
  let progress = template('progress.md').replace(/^\| ([1-5]) \| .*$/gm, '| $1 | 已完成 | 沿用现有分页契约 |')
    .replace('6 | 未设计', '6 | 进行中')
  save('progress.md', add(progress, '上下文', '| BC-TRAVEL-LIST | 已完成 | 见主文档排序场景 |'))
  save(report, add(template(report), '需求', ['REQ-001', 'REQ-002'].map(req =>
    '| ' + req + ' | UC-001 | BC-TRAVEL-LIST | SC-TRAVEL-LIST-001 | VT-001 |').join('\n')))
  simulateConfirmations(dir,1,5)
  assert.deepEqual(check().errors, [])
  edit(report, /^\| REQ-002 .*\n/m, '')
  assert.match(check().errors.join(), /REQ-002 与 UC-001 缺少需求追溯/)
})

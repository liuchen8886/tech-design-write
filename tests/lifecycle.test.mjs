import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../scripts/design-check.mjs', import.meta.url))
const fixture = fileURLToPath(new URL('./fixtures/withdrawal/', import.meta.url))
const main = 'design.md', report = 'verification.md', progress = 'progress.md'
const begin = '<!-- design-check:begin -->', end = '<!-- design-check:end -->'
const outside = text => [text.split(begin)[0], text.split(end)[1]]

function project(t) {
  const dir = mkdtempSync(join(tmpdir(), '设计 生命周期-'))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  cpSync(fixture, dir, {recursive: true})
  const read = file => readFileSync(join(dir, file), 'utf8')
  function change(file, pattern, to) {
    const before = read(file)
    const after = before.replace(pattern, to)
    assert.notEqual(after, before, '未修改预期的测试输入 ' + file)
    writeFileSync(join(dir, file), after)
  }
  function run(expected, ...args) {
    const result = spawnSync(process.execPath, [cli, '.', ...args], {cwd: dir, encoding: 'utf8'})
    assert.ifError(result.error)
    const output = (result.stdout + result.stderr).trim()
    assert.equal(result.status, expected, args.join(' ') + '\n' + output)
    return output
  }
  function hash() {
    const value = run(0, '--fingerprint')
    assert.match(value, /^[a-f0-9]{64}$/)
    return value
  }
  function addRow(file, title, row) {
    const tab = new RegExp('^\\| ' + title + ' \\|[^\\n]*\\n\\|[^\\n]+(?:\\n\\|[^\\n]+)*', 'm')
    change(file, tab, '$&\n| ' + row + ' |')
  }
  const snapshot = () => [main, progress, report].map(read)
  return {dir, read, change, run, hash, addRow, snapshot}
}

test('AI 意见与正式结论隔离，增加快照不改设计指纹，也无法证明人工通过', t => {
  const {dir, hash, change, run, read, snapshot} = project(t)
  run(0,'--final','--submit')
  const id=hash(), before=snapshot()
  mkdirSync(join(dir,'reviews'))
  const file='reviews/1.0-01.md'
  const ai='# AI 预审\n\n| 评审版本 | 设计指纹 | 结论 | 确认依据 |\n|---|---|---|---|\n| 1.0 | '+id+' | 通过 | 仅 AI 建议 |\n'
  writeFileSync(join(dir,file),ai)
  run(0,'--final')
  assert.equal(hash(),id)
  assert.deepEqual(snapshot(),before)
  change(main,'status: 待评审','status: 评审通过')
  assert.match(run(1,'--final'),/人工评审/)
  assert.equal(read(file),ai)
})

test('最终检查默认只读，阶段检查和指纹计算均无权提交', t => {
  const {snapshot, run} = project(t)
  const before = snapshot()
  run(0, '--final')
  for (const flags of [['--stage','6'], ['--context','todo'], ['--fingerprint']]) {
    run(2, ...flags, '--submit')
  }
  assert.deepEqual(snapshot(), before)
})

test('空行导致待决事项脱离表格时必须阻止送审', t => {
  const {change,run,snapshot} = project(t)
  change(progress, '## 变更、', '| OPEN-008 | 阻塞送审 | 未解决 | 缺少裁决规则 |\n\n## 变更、')
  const before = snapshot()
  assert.match(run(1,'--final','--submit'),/脱离表格/)
  assert.deepEqual(snapshot(),before)
})

test('脱离表格的阻塞项省略外侧竖线也不能被漏掉', t => {
  const {change,run,snapshot} = project(t)
  change(progress, '## 变更、', 'OPEN-008 | 阻塞送审 | 未解决 | 缺少裁决规则\n\n## 变更、')
  const before = snapshot()
  assert.match(run(1,'--final','--submit'),/脱离表格/)
  assert.deepEqual(snapshot(),before)
})

test('若人工依据误入自动区，保留证据并拒绝送审', t => {
  const {change,run,snapshot,read} = project(t)
  const table = read(report).match(/^\| 检查 \|[^\n]+(?:\n\|[^\n]+)*/m)[0]
  change(report, table, '')
  change(report, end, table+'\n'+end)
  const before = snapshot()
  assert.match(run(1,'--final','--submit'),/标记|自动化结构校验/)
  assert.deepEqual(snapshot(),before)
})

test('来源新增验收编号需纳入基线或明确排除依据', t => {
  const {change,hash,run} = project(t)
  change('prd.md', /$/, '\n- ACC-0088 下个版本支持补签。\n')
  change(report,/^checked:.*$/m,'checked: '+hash())
  assert.match(run(1,'--final','--submit'),/ACC-0088.*纳入需求/)
  change(report,'业务目标明确排除','ACC-0088 属于下个交付，业务目标明确排除')
  assert.match(run(0,'--final','--submit'),/WARN.*ACC-0088/)
})

test('正文里出现未定义的跨章节设计编号时即使复核指纹已更新仍要拒绝送审', t => {
  const {change,hash,run} = project(t)
  change(main, /$/, '\n依赖 DEC-987 的结论，参见 CT-TODO-023。\n')
  change(report,/^checked:.*$/m,'checked: '+hash())
  const result = run(1,'--final','--submit')
  assert.match(result,/未定义的编号 DEC-987/)
  assert.match(result,/未定义的编号 CT-TODO-023/)
})

test('最终送审只更改生命周期与自动块，重复提交失败，复验保持指纹', t => {
  const {read, hash, run, snapshot} = project(t)
  const id = hash()
  const [original, log, evidence] = snapshot()
  run(0, '--final', '--submit')
  assert.equal(read(main), original.replace('status: 设计中', 'status: 待评审'))
  assert.equal(read(progress), log)
  assert.deepEqual(outside(read(report)), outside(evidence))
  assert.ok(read(report).includes('送审凭据 ' + id))
  assert.equal(hash(), id)
  const submitted = snapshot()
  run(0, '--final')
  run(1, '--final', '--submit')
  assert.deepEqual(snapshot(), submitted)
})

test('仅写报告不产生送审凭据，手改状态也无法补发凭据', t => {
  const {read, change, run, snapshot} = project(t)
  run(0, '--final', '--write-report')
  assert.doesNotMatch(read(report), /送审凭据/)
  assert.match(read(main), /^status: 设计中$/m)
  change(main, 'status: 设计中', 'status: 待评审')
  const before = snapshot()
  assert.match(run(1, '--final', '--write-report'), /凭据/)
  assert.deepEqual(snapshot(), before)
})

test('报告重跑仅写指定区域，保留评审记录、混合换行与凭据', t => {
  const {read, hash, run, change, addRow} = project(t)
  run(0, '--final', '--submit')
  const id = hash()
  addRow(report, '评审版本', '1.0 | ' + id + ' | 通过 | 测试评审记录')
  change(report, '## 风险与遗留问题', '$&\r\n\r\n人工复核说明。')
  const before = outside(read(report))
  run(0, '--final', '--write-report')
  assert.deepEqual(outside(read(report)), before)
  assert.ok(read(report).includes('送审凭据 ' + id))
  assert.equal(hash(), id)
  run(0, '--final')
})

test('自动块标记缺失、重复或越界时保留全部原文', t => {
  for (const replacement of ['', end + '\n' + end, '## 人工记录\n' + end]) {
    const {snapshot, change, run} = project(t)
    change(report, end, replacement)
    const before = snapshot()
    for (const action of ['--write-report', '--submit']) {
      assert.match(run(1, '--final', action), /标记|自动化结构校验/)
      assert.deepEqual(snapshot(), before)
    }
  }
})

for (const [file, old, updated] of [
  ['prd.md', '60 秒', '30 秒'],
  ['contexts/approval.md', 'A-->>U: 200 已撤回 / 409 已通过', 'A-->>U: 200 已撤回 / 200 已通过'],
  ['contexts/todo.md', '延迟重试', '立即重试']
]) {
  test(file + ' 内容变化即使编号未变也须重新复核，旧凭据不能沿用', t => {
    const {snapshot, hash, change, run} = project(t)
    run(0, '--final', '--submit')
    const original = hash()
    change(file, old, updated)
    const current = hash()
    assert.notEqual(current, original)
    const before = snapshot()
    assert.match(run(1, '--final', '--write-report'), /指纹/)
    assert.deepEqual(snapshot(), before)
    change(report, 'checked: ' + original, 'checked: ' + current)
    assert.match(run(1, '--final'), /凭据/)
    change(main, 'status: 待评审', 'status: 评审修改中')
    run(0, '--final', '--submit')
    run(0, '--final')
  })
}

test('评审通过与可实施均要求对应版本、指纹和人工依据，最新同版结论优先', t => {
  const {hash, change, run, addRow} = project(t)
  run(0, '--final', '--submit')
  const id = hash()
  const record = '1.0 | ' + id
  change(main, 'status: 待评审', 'status: 评审通过')
  assert.match(run(1, '--final'), /评审/)
  addRow(report, '评审版本', '0.9 | ' + id + ' | 通过 | 测试旧版')
  addRow(report, '评审版本', '1.0 | ' + '0'.repeat(64) + ' | 通过 | 测试旧内容')
  addRow(report, '评审版本', record + ' | 通过 | 待补充')
  assert.match(run(1, '--final'), /评审/)
  change(main, 'status: 评审通过', 'status: 可实施')
  assert.match(run(1, '--final'), /评审/)
  addRow(report, '评审版本', record + ' | 通过 | 模拟评审纪要')
  run(0, '--final')
  addRow(report, '评审版本', record + ' | 退回 | 模拟复审纪要')
  assert.match(run(1, '--final'), /评审/)
})

test('排版调整重新送审后可引用原通过依据，但不能继承已撤销的结论', t => {
  const {hash, change, run, addRow} = project(t)
  const original = hash()
  run(0, '--final', '--submit')
  addRow(report, '评审版本', '1.0 | ' + original + ' | 通过 | 模拟历史评审')
  change(main, 'status: 待评审', 'status: 评审修改中')
  change(main, '## 需求基线', '\n## 需求基线')
  const updated = hash()
  assert.notEqual(updated, original)
  change(report, 'checked: ' + original, 'checked: ' + updated)
  run(0, '--final', '--submit')
  change(main, 'status: 待评审', 'status: 评审通过')
  addRow(report, '评审版本', '1.0 | ' + updated + ' | 沿用通过 | 仅补空行，依据 ' + original)
  run(0, '--final')
  change(report, '模拟历史评审 |', '$&\n| 1.0 | ' + original + ' | 退回 | 模拟撤销记录 |')
  assert.match(run(1, '--final'), /沿用|评审/)
})

test('内容结论存在缺口时最终提交不应写回任何文件', t => {
  for (const verdict of ['不通过', '无法判定']) {
    const {snapshot, change, run} = project(t)
    change(report, '| V12 | 通过 |', '| V12 | ' + verdict + ' |')
    const before = snapshot()
    assert.match(run(1, '--final', '--submit'), /V12/)
    assert.deepEqual(snapshot(), before)
  }
})

test('阻塞送审、阻塞实施和已解决事项影响不同阶段，进度变化不改变设计指纹', t => {
  const {hash, change, run, addRow, snapshot} = project(t)
  const id = hash()
  addRow(progress, '问题', 'OPEN-001 | 阻塞送审 | 未解决 | 并发业务规则缺失')
  const before = snapshot()
  assert.match(run(1, '--final', '--submit'), /OPEN-001/)
  assert.deepEqual(snapshot(), before)
  change(progress, '阻塞送审 | 未解决 | 并发业务规则缺失', '阻塞实施 | 未解决 | 评审裁决投递实现')
  assert.match(run(0, '--final', '--submit'), /WARN.*OPEN-001/)
  change(main, 'status: 待评审', 'status: 评审通过')
  addRow(report, '评审版本', '1.0 | ' + id + ' | 通过 | 模拟评审纪要')
  run(0, '--final')
  change(main, 'status: 评审通过', 'status: 可实施')
  assert.match(run(1, '--final'), /OPEN-001/)
  change(progress, '未解决 | 评审裁决投递实现', '已解决 | 维持原有发布器')
  run(0, '--final')
  assert.equal(hash(), id)
})

test('带 BOM、冒号前留空或使用 CRLF 的元数据在提交后仍可复验', t => {
  for (const [pattern, to] of [[/^/, '\uFEFF'], ['status:', 'status :'], [/\n/g, '\r\n']]) {
    const {read, hash, run, change} = project(t)
    change(main, pattern, to)
    const id = hash()
    if (!read(report).includes('checked: ' + id)) change(report, /^checked:.*$/m, 'checked: ' + id)
    run(0, '--final', '--submit')
    assert.match(read(main), /^status\s*:\s*待评审$/m)
    assert.equal(hash(), id)
    run(0, '--final')
  }
})

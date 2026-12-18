import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { simulateConfirmations } from './stage-fixture.mjs'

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
  const {dir,change,hash,run} = project(t)
  change('prd.md', /$/, '\n- ACC-0088 下个版本支持补签。\n')
  change(report,/^checked:.*$/m,'checked: '+hash())
  assert.match(run(1,'--final','--submit'),/ACC-0088.*纳入需求/)
  change(report,'业务目标明确排除','ACC-0088 属于下个交付，业务目标明确排除')
  assert.match(run(1,'--final','--submit'),/阶段 1 人工确认已失效/)
  simulateConfirmations(dir,1)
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
  change(report, '## 技术评审记录', '$&\r\n\r\n人工复核说明。')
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
    const {dir, snapshot, hash, change, run} = project(t)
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
    const first = file==='prd.md' ? 1 : 5
    assert.match(run(1,'--final','--submit'),new RegExp('阶段 '+first+' 人工确认已失效'))
    simulateConfirmations(dir,first)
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
  const {dir, hash, change, run, addRow} = project(t)
  const original = hash()
  run(0, '--final', '--submit')
  addRow(report, '评审版本', '1.0 | ' + original + ' | 通过 | 模拟历史评审')
  change(main, 'status: 待评审', 'status: 评审修改中')
  change(main, '## 需求基线', '\n## 需求基线')
  const updated = hash()
  assert.notEqual(updated, original)
  change(report, 'checked: ' + original, 'checked: ' + updated)
  simulateConfirmations(dir,6)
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
    const {dir, read, hash, run, change} = project(t)
    change(main, pattern, to)
    const id = hash()
    if (!read(report).includes('checked: ' + id)) change(report, /^checked:.*$/m, 'checked: ' + id)
    simulateConfirmations(dir,6)
    run(0, '--final', '--submit')
    assert.match(read(main), /^status\s*:\s*待评审$/m)
    assert.equal(hash(), id)
    run(0, '--final')
  }
})

test('六阶段逐次展示，只在收到当前阶段确认后放行，仍须另行整体评审', t => {
  const {run,read,change,addRow,snapshot} = project(t)
  change(progress,/^\| [1-6] \| [0-9a-f]{64} .*\n/gm,'')
  change(progress,/^\| ([1-6]) \| 已完成 /gm,'| $1 | 未设计 ')
  for (let stage=1; stage<=6; stage++) {
    change(progress,'| '+stage+' | 未设计 |','| '+stage+' | 待确认 |')
    const before=snapshot()
    const result=run(0,'--stage',String(stage))
    const digest=result.match(/待人工确认，阶段指纹 ([a-f0-9]{64})/)?.[1]
    assert.ok(digest,result)
    const blocked = stage===6 ? ['--final','--submit'] : ['--stage',String(stage+1)]
    assert.match(run(1,...blocked),new RegExp('阶段 '+stage+'.*人工确认'))
    if (stage===4) assert.match(run(1,'--context','approval'),/阶段 4.*人工确认/)
    if (stage===6) assert.match(run(1,'--final','--write-report'),/阶段 6.*人工确认/)
    assert.deepEqual(snapshot(),before)
    change(progress,'| '+stage+' | 待确认 |','| '+stage+' | 已完成 |')
    assert.match(run(1,...blocked),new RegExp('阶段 '+stage+'.*人工确认'))
    addRow(progress,'确认阶段',stage+' | '+digest+' | 确认 | 模拟用户回复，同意阶段 '+stage+' 展示稿')
    assert.match(run(0,'--stage',String(stage)),/人工确认记录与当前内容相符/)
  }
  run(0,'--final')
  assert.match(read(main),/status: 设计中/)
  run(0,'--final','--submit')
  assert.match(read(main),/status: 待评审/)
  change(main,'status: 待评审','status: 评审通过')
  assert.match(run(1,'--final'),/人工评审通过记录/)
})

test('旧进度缺阶段确认表时允许取设计指纹，不能默认放行、写报告或送审', t => {
  const {change,run,hash,snapshot} = project(t)
  const old = hash()
  change(progress,/## 阶段人工确认[\s\S]*?(?=## 待决问题)/,'')
  const before=snapshot()
  assert.equal(hash(),old)
  for (const flags of [['--stage','2'],['--context','todo'],['--final','--write-report'],['--final','--submit']])
    assert.match(run(1,...flags),/确认阶段.*唯一表格/)
  assert.deepEqual(snapshot(),before)
})

test('同阶段最新退回优先，重确认后不得接用较早的后续确认', t => {
  const {addRow,read,run} = project(t)
  const digest = read(progress).match(/^\| 3 \| ([a-f0-9]{64}) /m)[1]
  addRow(progress,'确认阶段','3 | '+digest+' | 退回 | 模拟用户退回本阶段')
  assert.match(run(1,'--stage','4'),/阶段 3.*人工确认/)
  addRow(progress,'确认阶段','3 | '+digest+' | 确认 | 模拟用户复查后接受原方案')
  run(0,'--stage','3')
  assert.match(run(1,'--stage','4'),/阶段 4 人工确认已失效/)
  assert.match(run(1,'--final','--submit'),/确认顺序/)
})

test('拒绝空白、占位或只有自动检查的依据，也拒绝冒用整稿指纹', t => {
  for (const reason of ['', '未确认','待补充','自动通过','AI 确认']) {
    const {change,run} = project(t)
    change(progress,'模拟用户回复，确认第 1 阶段展示稿',reason)
    assert.match(run(1,'--stage','2'),/确认依据|必要单元格/)
  }
  const {change,hash,run} = project(t)
  change(progress,/^\| 1 \| [a-f0-9]{64}/m,'| 1 | '+hash())
  assert.match(run(1,'--stage','2'),/阶段 1 人工确认已失效/)
})

test('等待期间变更前序设计须重新展示，仅补写后续的契约索引不影响前四阶段', t => {
  const {change,run} = project(t)
  change(main,'| CT-APPROVAL-001 | 集成事件','| CT-APPROVAL-001 | 撤回集成事件')
  run(0,'--stage','4')
  assert.match(run(1,'--stage','5'),/阶段 5 人工确认已失效/)
  change(progress,'| 2 | 已完成 |','| 2 | 待确认 |')
  const old = run(0,'--stage','2').match(/阶段指纹 ([a-f0-9]{64})/)[1]
  change(main,'## 业务架构与行为','$&\n\n增加了新的异常分支。')
  const current = run(0,'--stage','2').match(/阶段指纹 ([a-f0-9]{64})/)[1]
  assert.notEqual(current,old)
  run(0,'--stage','1')
  change(progress,'| 2 | 待确认 |','| 2 | 已完成 |')
  assert.match(run(1,'--stage','3'),/阶段 2 人工确认已失效/)
})

test('局部上下文通过不能放行阶段五，第六阶段展示前必须完成证据复核', t => {
  const {change,run} = project(t)
  change(progress,'| 5 | 已完成 |','| 5 | 待确认 |')
  change(progress,'| BC-TODO | 已完成 |','| BC-TODO | 进行中 |')
  assert.doesNotMatch(run(0,'--context','approval'),/阶段指纹/)
  assert.match(run(1,'--stage','5'),/上下文进度/)
  change(progress,'| BC-TODO | 进行中 |','| BC-TODO | 已完成 |')
  change(progress,'| 5 | 待确认 |','| 5 | 已完成 |')
  change(progress,'| 6 | 已完成 |','| 6 | 待确认 |')
  change(report,'| V12 | 通过 |','| V12 | 不通过 |')
  assert.match(run(1,'--stage','6'),/V12/)
})

test('第六阶段验证证据改变后需要重新确认，前五阶段及原设计指纹不受影响', t => {
  const {run,change,hash} = project(t)
  const old=hash()
  change(report,'## 场景推演','$&\n\n新增一条故障推演。')
  assert.equal(hash(),old)
  run(0,'--stage','5')
  assert.match(run(1,'--final','--submit'),/阶段 6 人工确认已失效/)
})

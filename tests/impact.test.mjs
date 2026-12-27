import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { simulateConfirmations } from './stage-fixture.mjs'

const cli = fileURLToPath(new URL('../scripts/design-check.mjs',import.meta.url))
const main='design.md', log='progress.md', report='verification.md', budget='contexts/budget.md'

function workspace(t, fixture='quota') {
  const root = mkdtempSync(join(tmpdir(),'增量修订-'))
  const dir = join(root,'fixtures',fixture)
  if (fixture==='sorting') cpSync(new URL('scenarios/inputs/sorting.md',import.meta.url),join(root,'scenarios/inputs/sorting.md'))
  cpSync(new URL('fixtures/'+fixture+'/',import.meta.url),dir,{recursive:true})
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const read = file => readFileSync(join(dir,file),'utf8')
  const edit = (file,from,to) => {
    const original=read(file)
    const updated=original.replace(from,to)
    assert.notEqual(updated,original,String(from))
    writeFileSync(join(dir,file),updated)
  }
  const run = (status,...args) => {
    const proc=spawnSync(process.execPath,[cli,dir,...args],{encoding:'utf8'})
    const output=proc.stdout+proc.stderr
    assert.equal(proc.status,status,output)
    return output
  }
  const impact = () => run(0,'--impact')
  const fingerprint = () => run(0,'--fingerprint').trim()
  const save = () => run(0,'--save-baseline').match(/修订基线 ([a-f0-9]{16})/)[1]
  const row = (file,field,data) => {
    const table = new RegExp('^\\| '+field+' \\|.*(?:\\n\\|.*)+','m')
    if (!table.test(read(file))) {
      const template=readFileSync(new URL('../plugins/tech-design-skills/shared/assets/templates/'+file,import.meta.url),'utf8')
      edit(file,/$/,'\n\n'+template.match(table)[0]+'\n')
    }
    edit(file,table,'$&\n| '+data+' |')
  }
  const plan = (key,data) => row(log,'修订基线',key+' | '+data)
  const results = (key,data) => row(report,'复验基线',key+' | '+fingerprint()+' | '+data)
  const carry = (key,scope) => {
    const output=impact()
    const token=output.match(new RegExp('待核对沿用阶段 '+scope+' 依赖指纹 ([a-f0-9]{64})'))?.[1]
    assert.ok(token,output)
    row(log,'依赖基线',key+' | '+scope+' | '+token+' | 对照原稿，未改变本阶段输入与约束')
  }
  const checked = () => edit(report,/^checked:.*$/m,'checked: '+fingerprint())
  const confirm = stage => simulateConfirmations(dir,stage,stage)
  return {run,read,edit,save,impact,plan,results,carry,checked,confirm}
}

test('影响分析只读，旧稿先核实原始确认，保存可重试，缺证据不能建立基线', t=>{
  const {read,edit,run,save,impact}=workspace(t)
  const original=read(log)
  assert.match(impact(),/缺少已核验/)
  assert.equal(read(log),original)
  run(2,'--impact','--submit')
  run(2,'--impact','--save-baseline')
  edit(log,'模拟用户逐阶段回复，第 2 阶段同意','未确认')
  run(1,'--save-baseline')
  assert.doesNotMatch(read(log),/design-baseline:/)
  edit(log,'未确认','模拟用户逐阶段回复，第 2 阶段同意')
  const key=save(), saved=read(log)
  assert.equal(save(),key)
  assert.match(impact(),/变化文件 无/)
  assert.equal(read(log),saved)
  edit(log,'模拟用户逐阶段回复，第 1 阶段同意','改写历史确认')
  assert.match(run(1,'--final'),/原人工确认/)
})

test('PRD 同编号改时限能定位原文、用例与场景，删除跨上下文契约仍可找回消费方',t=>{
  const {edit,save,impact,read}=workspace(t)
  save()
  edit('prd.md','一分钟内','三十秒内')
  const changed=impact()
  assert.match(changed,/阶段自身变化 1\n/)
  assert.match(changed,/依据 PRD#ACC-0008/)
  assert.match(changed,/SC-BUDGET-002/)
  assert.match(changed,/需核对适用性的原证据 .*V09/)
  edit('contexts/approval.md',/### 撤回事实发布（CT-APPROVAL-001）[\s\S]*?(?=### 错误与状态)/,'')
  const before=[read(log),read(report),read(main)]
  const output=impact()
  assert.match(output,/删除 contexts\/approval.md#撤回事实发布/)
  assert.match(output,/CT-APPROVAL-001 → BC-APPROVAL → BC-BUDGET/)
  assert.deepEqual([read(log),read(report),read(main)],before)
})

test('L0 图中文字等价变更保留原始人工记录，凭据绑定实际差异并支持下一轮',t=>{
  const {edit,run,save,read,plan,results,carry,checked,impact}=workspace(t)
  const key=save()
  plan(key,'L0 | 无 | 无 | 时序图仅调整参与者显示名，消息和次序一致')
  edit(budget,'participant B as 预算','participant B as 预算服务')
  checked()
  assert.match(run(1,'--final'),/增量复验缺少/)
  results(key,'沿用证据 | 全部 | 原 V01 至 V12 仍适用，消息、行为与验收断言相同')
  assert.match(run(1,'--final','--submit'),/阶段 5 人工确认已失效/)
  carry(key,'5,6')
  run(0,'--final')
  assert.equal(read(log).match(/模拟用户逐阶段回复/g).length,6)
  edit(budget,'participant B as 预算服务','participant B as 预算系统')
  assert.match(run(1,'--final'),/阶段 5 人工确认已失效/)
  edit(budget,'participant B as 预算系统','participant B as 预算服务')
  const next=save()
  assert.notEqual(next,key)
  assert.match(impact(),/阶段自身变化 无/)
  run(0,'--final')
  plan(next,'L0 | 无 | 无 | PRD 只增加空行')
  edit('prd.md',/$/,'\n')
  results(next,'沿用证据 | 全部 | 原文验收条款逐字相同')
  carry(next,'1,2,3,4,5,6')
  checked()
  run(0,'--final','--submit')
  run(0,'--final')
  edit(main,'status: 待评审','status: 评审通过')
  assert.match(run(1,'--final'),/人工评审通过记录/)
})

test('L1 只确认第五阶段并复验索引证据，第六阶段交付方案可沿用',t=>{
  const {edit,run,save,plan,results,carry,checked,confirm}=workspace(t)
  const key=save()
  plan(key,'L1 | 5 | V07,V09 | 补充预算访问路径，沿用交付和回滚')
  edit(main,'version: "1.0"','version: "1.1"')
  edit(budget,'账户标识，建索引','账户标识，建组合索引')
  run(0,'--context','budget')
  assert.match(run(1,'--final'),/阶段 5 需要本轮人工确认/)
  confirm(5)
  results(key,'局部复验 | V07,V09 | 复核访问路径与并发写入成本，原上线顺序仍适用')
  results(key,'沿用证据 | 其余 | 对照原业务用例和验收样例，查询语义一致')
  checked()
  carry(key,'6')
  run(0,'--final')
  edit(report,'查询语义一致','变动后的新结论')
  assert.match(run(1,'--final'),/阶段 6 人工确认已失效/)
})

test('L3 非连续重新确认 3、5、6，第四阶段依赖核对必须绑定上游的新确认',t=>{
  const {edit,run,save,plan,results,carry,checked,confirm}=workspace(t)
  const key=save()
  plan(key,'L3 | 3,5,6 | V04,V07,V11 | 调整撤回事实归属说明和事件字段')
  edit(main,'version: "1.0"','version: "1.1"')
  edit(main,'独占撤回生效时间','独占撤回事由和生效时间')
  carry(key,'4')
  assert.match(run(1,'--stage','5'),/阶段 3 需要本轮人工确认/)
  confirm(3)
  assert.match(run(1,'--stage','5'),/阶段 4 人工确认已失效/)
  carry(key,'4')
  edit('contexts/approval.md','eventId | 事件编号','eventId | 事件唯一编号')
  confirm(5)
  edit(main,'暂停预算服务','检查事件字段后暂停预算服务')
  results(key,'局部复验 | V04,V07,V11 | 核对审批事件提供方及预算接收的样例')
  results(key,'沿用证据 | 其余 | 核对其余条目与原版时限、恢复和监测要求一致')
  checked()
  assert.match(run(1,'--final','--submit'),/阶段 6 需要本轮人工确认/)
  confirm(6)
  run(0,'--final','--submit')
  run(0,'--final')
  save()
  run(0,'--final')
  edit(log,'调整撤回事实归属说明和事件字段','事后改动计划')
  assert.match(run(1,'--final'),/历史复验记录/)
})

test('局部计划遗漏其他实质变化或错误复用 V 证据时阻止送审', t=>{
  const {edit,run,save,plan,results,checked}=workspace(t)
  const key=save()
  plan(key,'L2 | 5 | V07 | 修改额度的局部实现')
  edit(main,'version: "1.0"','version: "1.1"')
  edit(main,'保留两服务','改为三服务')
  edit(report,'原子更新和查询','新的写入和查询')
  edit(report,'限每份申请一笔占用','限每份申请两笔占用')
  results(key,'沿用证据 | 全部 | 声称全部可以复用')
  checked()
  const output = run(1,'--final','--submit')
  assert.match(output,/阶段 4 自身内容变化/)
  assert.match(output,/V02 已列入复验计划或原证据变化/)
  assert.match(output,/V07 已列入复验计划或原证据变化/)
})

test('L4 全部重新确认必须按顺序，计划复验不能用旧结论替代',t=>{
  const {edit,run,save,plan,results,checked,confirm}=workspace(t)
  const key=save()
  plan(key,'L4 | 全部 | 全部 | 核对全局业务时限和所有下游前提')
  edit(main,'version: "1.0"','version: "1.1"')
  edit('prd.md','一分钟内','三十秒内')
  assert.match(run(1,'--stage','2'),/阶段 1 需要本轮人工确认/)
  confirm(1)
  assert.match(run(1,'--stage','3'),/阶段 2 需要本轮人工确认/)
  results(key,'沿用证据 | 全部 | 旧机制依赖时限')
  checked()
  assert.match(run(1,'--final','--submit'),/V12 已列入复验计划/)
})

test('L0 禁止更改追溯关系，损坏的基线拒绝写回',t=>{
  const {edit,read,run,save,plan}=workspace(t)
  const key=save()
  plan(key,'L0 | 无 | 无 | 声称只调整显示')
  edit(report,'SC-BUDGET-001 | VT-002','SC-BUDGET-001 | VT-003')
  assert.match(run(1,'--final'),/不可改变追溯关系/)
  edit(log,'design-baseline:'+key,'design-baseline:broken')
  const before=read(log)
  assert.match(run(1,'--save-baseline'),/基线损坏/)
  assert.equal(read(log),before)
})

for (const name of ['withdrawal','sorting']) test('旧版 '+name+' 原结构可建基线及只读复查',t=>{
  const {run,save,read,impact}=workspace(t,name)
  const original=read(main)
  save()
  assert.match(impact(),/阶段自身变化 无/)
  run(0,'--final')
  assert.equal(read(main),original)
})

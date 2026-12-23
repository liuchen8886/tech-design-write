import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { inspect } from '../plugins/tech-design-skills/shared/scripts/check-design.mjs'
import { parseMarkdown } from '../plugins/tech-design-skills/shared/scripts/markdown.mjs'
import { phases, checkLayout } from '../plugins/tech-design-skills/shared/scripts/layout.mjs'
import { simulateConfirmations } from './stage-fixture.mjs'

const main = 'design.md', budget = 'contexts/budget.md', approval = 'contexts/approval.md'
const source = fileURLToPath(new URL('fixtures/quota/', import.meta.url))
const template = name => readFileSync(new URL('../plugins/tech-design-skills/shared/assets/templates/'+name,import.meta.url),'utf8')
const cli = fileURLToPath(new URL('../scripts/design-check.mjs',import.meta.url))

function project(t, fixture='quota') {
  const dir = mkdtempSync(join(tmpdir(),'文档结构-'))
  t.after(() => rmSync(dir,{force:true,recursive:true}))
  cpSync(new URL('fixtures/'+fixture+'/',import.meta.url),dir,{recursive:true})
  const read = file => readFileSync(join(dir,file),'utf8')
  const save = (file,text) => writeFileSync(join(dir,file),text)
  const edit = (file,from,to) => {
    const old = read(file)
    const next = old.replace(from,to)
    assert.notEqual(next,old,String(from))
    save(file,next)
  }
  const check = (stage=6,context) => inspect(dir,{stage,context,final:false})
  const run = (status,...args) => {
    const proc=spawnSync(process.execPath,[cli,dir,...args],{encoding:'utf8'})
    const output=proc.stdout+proc.stderr
    assert.equal(proc.status,status,output)
    return output
  }
  return {dir,read,save,edit,check,run}
}

test('真实模板起稿，按六阶段填写，逐次确认后可送审且仍不能自行通过',t=>{
  const {dir,read,save,edit,check,run}=project(t)
  const report=read('verification.md')
  const initial=template(main).replace('{{slug}}','quota').replace('{{系统或功能}}','差旅撤回与额度释放')
    .replace('{{本设计的业务交付、读者和系统边界}}','供审批和预算团队联合评审。范围从已授权的申请撤回开始，直到员工读到实际可用额度')
  const split = text => text.split(/(?=^## )/m)
  const chapters=split(read(main)), working=split(initial)
  assert.equal(working.length,7)
  assert.equal(working[0],chapters[0])
  assert.equal(parseMarkdown(initial).meta.design_layout,'2')
  rmSync(join(dir,'contexts'),{recursive:true})
  save('verification.md',template('verification.md'))
  save('progress.md',template('progress.md').replace('## 需求基线、版本与已确认决策引用',
    '$&\n\n设计 1.0，依据[需求快照](prd.md)。')+'\n模拟逐阶段展示，保留草稿。\n')
  for (let n=1;n<=6;n++) {
    assert.ok(working[n].startsWith('## '+phases[n-1]+'\n'))
    working[n]=chapters[n]
    save(main,working.join(''))
    if (n===5) {
      cpSync(join(source,'contexts'),join(dir,'contexts'),{recursive:true})
      edit('progress.md',/\| 上下文 \| 进度 .+\n\| --- .+/,
        '$&\n| BC-APPROVAL | 已完成 | 审批 |\n| BC-BUDGET | 已完成 | 预算 |')
    }
    if (n===6) save('verification.md',report)
    edit('progress.md',new RegExp('^\\| '+n+' \\| (?:进行中|未设计) \\| 未校验','m'),
      '| '+n+' | 待确认 | 对照额度需求，核对本阶段结果')
    assert.deepEqual(check(n).errors,[],'阶段 '+n)
    if (n===5) for (const ctx of ['approval','budget']) assert.deepEqual(check(5,ctx).errors,[])
    if (n<6) assert.match(check(n+1).errors.join(),new RegExp('阶段 '+n+'.*人工确认'))
    else assert.match(run(1,'--final','--submit'),/阶段 6.*人工确认/)
    simulateConfirmations(dir,n,n)
  }
  run(0,'--final','--submit')
  run(0,'--final')
  edit(main,'status: 待评审','status: 评审通过')
  assert.match(run(1,'--final'),/人工评审通过记录/)
})

test('上下文模板采用七章，适配业务命名后 H3 可裁剪，模型可使用 H4 与 H5',t=>{
  const {edit,check}=project(t)
  const draft=template('context.md').replace('{{限界上下文名称}}','预算')
    .replace('{{本上下文负责的业务结果及适用范围}}','负责额度释放')
  const errors=[]
  checkLayout({name:budget,...parseMarkdown(draft)},e=>errors.push(e),{context:true})
  assert.deepEqual(errors,[])
  edit(budget,'### 值对象','### 额度与时刻\n\n#### 额度金额\n\n##### 计量单位')
  assert.deepEqual(check(5,'budget').errors,[])
})

test('模型可用图完整表达，空围栏、注释和代码示例不能替代模型',t=>{
  const {edit,check}=project(t)
  const model = /### 实体与关系[\s\S]*?(?=## 数据模型与持久化)/
  edit(budget,model,'### 实体与关系\n\n~~~mermaid\nclassDiagram\n  Account --> Hold\n~~~\n\n')
  assert.deepEqual(check(5,'budget').errors,[])
  edit(budget,model,'### 实体与关系\n\n~~~mermaid\n\n~~~\n<!-- 待补充 -->\n~~~md\n模型样例\n~~~\n\n')
  assert.match(check(5,'budget').errors.join(),/缺少正文.*领域模型与状态/)
})

for (const [name,file,from,to,diagnostic] of [
  ['文档名称缺失',main,'# 差旅撤回与额度释放 技术设计','',/唯一 H1/],
  ['重复 H1',budget,'## 职责与边界','# 多余标题\n\n## 职责与边界',/唯一 H1/],
  ['标题前混入正文',budget,'# 预算上下文详细设计','提前写入的说明。\n\n$&',/元数据之后须先写 H1/],
  ['缺定位说明',main,/^供审批和预算团队.+$/m,'',/文档定位/],
  ['导航多列',main,'章节 | 阅读重点 | 常用索引','章节 | 阅读重点 | 常用索引 | 额外列',/三列导航/],
  ['导航错位',budget,'[接口契约](#接口契约)','[接口契约](#场景详设)',/导航表须按/],
  ['缺评审链接',budget,'[技术评审记录](../verification.md#技术评审记录)','评审',/关联设计文档和技术评审记录/],
  ['未知结构版本',main,'design_layout: "2"','design_layout: "3"',/design_layout 版本未知/],
  ['无第五章',main,'## 上下文详细设计与实施规范','### 旧约定',/二级标题名称及顺序/],
  ['上下文 H2 乱序',budget,/^## (领域模型与状态|场景详设)$/gm,(_,h)=>'## '+(h==='场景详设'?'领域模型与状态':'场景详设'),/二级标题名称及顺序/],
  ['专属主题擅用 H2',approval,'### 模块职责','## 模块职责',/二级标题名称及顺序/],
  ['完成的上下文缺机制说明',budget,/### 占用释放与去重[\s\S]*?(?=## 场景详设)/,'### 占用释放与去重\n\n',/缺少正文.*业务规则与核心机制/],
  ['第五章缺少独立文件链接',main,'[预算详设](contexts/budget.md)','预算详设',/第五章缺少.*BC-BUDGET/],
  ['新稿错误沿用本文',main,'[预算](contexts/budget.md)','本文',/独立的上下文详设/],
  ['主文档混入局部定义',main,'### 通用数据表设计规范','### 明细（CT-BUDGET-003）',/应放在上下文/],
  ['纯编号标题',budget,'释放占用额度（SC-BUDGET-001）','SC-BUDGET-001',/需要语义标题/],
  ['契约移入错误章节',approval,'### 模块职责','### 入口（CT-APPROVAL-003）',/应放在上下文的「接口契约」/],
  ['层级错误',budget,'### 释放占用额度（SC-','#### 释放占用额度（SC-',/须用 H3/],
  ['指向别处的锚点',budget,'<a id="sc-budget-001"></a>','$&\n\n另一段说明。',/锚点错位/],
  ['锚点混入上文',budget,'<a id="sc-budget-001"></a>','前一节的说明。$&',/锚点错位/],
  ['锚点重复',approval,'<a id="ct-approval-001"></a>','$&\n$&',/重复锚点/],
  ['锚点与自动标题重名',approval,'### 模块职责','<a id="模块职责"></a>\n\n$&',/标题与显式锚点重复/],
  ['缺场景锚点',budget,'<a id="sc-budget-002"></a>','',/缺少对应的稳定锚点/],
  ['重复语义编号',budget,'查看释放进度（SC-BUDGET-002）','查询（SC-BUDGET-001）',/重复定义 SC-BUDGET-001/],
  ['错误契约目标',main,'#ct-approval-001)','#sc-approval-001)',/定义应链接到/],
  ['无实际内容的场景',budget,/### 释放占用额度（SC-BUDGET-001）[\s\S]*?(?=<a id="sc-budget-002")/,'### 释放占用额度（SC-BUDGET-001）\n\n#### 仅标题\n\n',/SC-BUDGET-001 缺少正文/]
]) {
  test('新结构拒绝'+name,t=>{
    const {edit,check}=project(t)
    edit(file,from,to)
    assert.match(check(5).errors.join('\n'),diagnostic)
  })
}

test('改名保留旧链接和别名，前四次确认不变，只有第五至六阶段需重验',t=>{
  const {dir,edit,check,run}=project(t)
  edit(budget,'<a id="sc-budget-001"></a>','<a name="release"></a>\n$&')
  edit(budget,'释放占用额度（SC-BUDGET-001）','核销占用（SC-BUDGET-001）')
  edit(budget,'### 场景索引','### 场景索引\n\n[旧版入口](#release)')
  assert.deepEqual(check(4).errors,[])
  assert.match(check(5).errors.join(),/阶段 5 人工确认已失效/)
  assert.match(run(1,'--final','--submit'),/内容复核指纹/)
  edit('verification.md',/^checked:.*$/m,'checked: '+run(0,'--fingerprint').trim())
  simulateConfirmations(dir,5)
  run(0,'--final')
})

test('第四章完整参与确认，第五章的实施约定和索引独立于前四阶段',t=>{
  const {edit,check}=project(t)
  edit(main,'按试点账户','按入选账户')
  assert.deepEqual(check(5).errors,[])
  edit(main,'新增列用小写下划线','新增列沿用项目规范')
  assert.deepEqual(check(4).errors,[])
  assert.match(check(5).errors.join(),/阶段 5 人工确认已失效/)
  edit(main,'### 技术验证与架构质量','### 契约索引\n\n新增的架构选择。\n\n### 技术验证与架构质量')
  assert.match(check(4).errors.join(),/阶段 4 人工确认已失效/)
})

test('老稿纯编号切换为语义标题后，原自动锚点可由同名显式锚点承接',t=>{
  const {dir,edit,check,run}=project(t,'withdrawal')
  run(0,'--final')
  edit(approval,'### CT-APPROVAL-001','<a id="ct-approval-001"></a>\n\n### 撤回事件（CT-APPROVAL-001）')
  assert.deepEqual(check(4).errors,[])
  assert.match(check(5).errors.join(),/阶段 5 人工确认已失效/)
  edit('verification.md',/^checked:.*$/m,'checked: '+run(0,'--fingerprint').trim())
  simulateConfirmations(dir,5)
  run(0,'--final')
})

test('老稿已有同名锚点只提示复核，改动已确认稿仍会使第五阶段失效',t=>{
  const {dir,edit,check,run}=project(t,'withdrawal')
  edit(approval,'### CT-APPROVAL-001','<a id="ct-approval-001"></a>\n\n$&')
  assert.match(check(5).errors.join(),/阶段 5 人工确认已失效/)
  edit('verification.md',/^checked:.*$/m,'checked: '+run(0,'--fingerprint').trim())
  simulateConfirmations(dir,5)
  assert.match(run(0,'--final'),/WARN .*标题与显式锚点重复 ct-approval-001/)
})

test('只消费外部契约的上下文可复用外部存储，无需新增表或本地 CT 定义',t=>{
  const {edit,check}=project(t)
  edit(main,/^\| CT-BUDGET-001 .*\n/m,'')
  edit(budget,'[余额查询](#ct-budget-001)','外部余额查询')
  edit(budget,/### 存储规范与数据表总览[\s\S]*?(?=## 接口契约)/,
    '### 访问路径与事务边界\n\n由外部服务维护，按申请编号查询。本地无存储。\n\n')
  edit(budget,/消费\[审批的撤回事实\][\s\S]*?(?=### 错误与状态)/,
    '只消费[撤回事实](approval.md#ct-approval-001)，沿用原外部查询接口。\n\n')
  assert.deepEqual(check(5,'budget').errors,[])
})

test('新结构在第四章误放契约索引时要求移回第五章',t=>{
  const {read,edit,check}=project(t)
  const index=read(main).match(/### 跨上下文契约索引[\s\S]*?(?=## 交付与验证)/)[0]
  edit(main,index,'')
  edit(main,'## 上下文详细设计与实施规范',index+'$&')
  assert.match(check(5).errors.join(),/契约 类型 提供方 使用方 定义.*应放在「上下文详细设计与实施规范」/)
})

test('待确认稿检查当前章与文档头的变量，允许未来空骨架，完成的详设不能残留变量',t=>{
  const {edit,check}=project(t)
  edit('progress.md','| 5 | 已完成 |','| 5 | 待确认 |')
  edit(main,'### 风险与待决事项','### {{未来章节名称}}')
  assert.deepEqual(check(5).errors,[])
  edit(main,'### 通用数据表设计规范','### {{本章标题}}\n\n$&')
  assert.deepEqual(check(5).errors,['design.md 有未清理的占位符'])
  edit(main,'### {{本章标题}}\n\n','')
  edit(budget,'### 值对象','### {{模型名称}}')
  assert.deepEqual(check(5,'budget').errors,['contexts/budget.md 有未清理的占位符'])
  edit(main,'# 差旅撤回与额度释放 技术设计','# {{系统或功能}} 技术设计')
  assert.deepEqual(check(1).errors,['design.md 有未清理的占位符'])
})

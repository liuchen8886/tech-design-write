import { readFileSync, readdirSync, existsSync, lstatSync, statSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
import { parseMarkdown, checkLinks } from './markdown.mjs'
import { evidenceChapters } from './impact.mjs'
import { revision } from './revision.mjs'
import { checkTrace } from './trace.mjs'
import { chapterAt, checkLayout, phases } from './layout.mjs'

const dimensions = '业务架构 用例图 状态机 领域边界 系统上下文 开发架构 运行架构 数据模型 接口与事件 技术难点 非功能性需求 上线与回滚'.split(' ')
const states = ['未设计','进行中','等待决策','部分完成','已完成']
const submitted = new Set(['待评审','评审通过','可实施'])
const incomplete = /^(?:未执行|未校验|未设计|待补充|待填写|TBD|TODO|[-—]+)$/i
const sha = b => createHash('sha256').update(b).digest('hex')
const target = cell => /^\[[^\]]+\]\((.+)\)$/.exec(cell)?.[1] ?? cell
const blank = s => !s || incomplete.test(s.trim())
const start = '<!-- design-check:begin -->', end = '<!-- design-check:end -->'

// Ignore status alone in the hash. Apply the same edit when persisting a transition.
export function withStatus(text, status) {
  return text.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/,
    header => header.replace(/^status[ \t]*:.*$/m, status ? 'status: '+status : 'status:'))
}

// Refuse a damaged boundary even if replacing it would make subsequent checks pass.
function managedBlock(report, fail) {
  const { text, headings } = report
  const bounds = [start, end].map(mark => text.indexOf(mark))
  const [a, b] = bounds
  const section = headings.find(h => h.title === '自动化结构校验' && h.level === 2)
  const next = headings.find(h => h.line > section?.line && h.level <= 2)
  const lines = text.split('\n')
  const before = lines.slice(0, section?.line).join('\n')
  const after = lines.slice(0, next?.line - 1).join('\n')
  const body = text.slice(a + start.length, b)
  const unexpected = body.split(/\r?\n/).some(line => line.trim() &&
    !/^(?:尚未执行最终校验。|最终自动校验通过 [\dT:Z.-]+|(?:设计指纹|送审凭据) [a-f0-9]{64}|(?:INFO|WARN) [^|]+)$/.test(line))
  if (!section || !next || a < 0 || b <= a ||
      unexpected ||
      a !== text.lastIndexOf(start) || b !== text.lastIndexOf(end) ||
      a < before.length || b + end.length > after.length ||
      !lines.some(l => l.trim() === start) || !lines.some(l => l.trim() === end) ||
      text.slice(before.length, a).trim() || text.slice(b+end.length, after.length).trim()) {
    fail('verification.md 自动化结构校验区标记缺失、重复、越界或混入正文，保留原文')
    return null
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  return { body, replace: s =>
    text.slice(0, a + start.length) + eol + s.replace(/\r?\n/g,eol) + eol + text.slice(b) }
}

function section(doc, title, fail, requireBody = false) {
  const heads = doc.headings.filter(h => h.level === 2 && h.title === title)
  if (heads.length !== 1) return fail(`${doc.name} 需要唯一的二级标题「${title}」`)
  const from = heads[0].line
  const to = doc.headings.find(h => h.level <= 2 && h.line > from)?.line
  if (requireBody && !doc.plain.split('\n').slice(from, to ? to-1 : undefined)
      .some(line => line.trim() && !/^\s*[#|]/.test(line) && !blank(line))) {
    fail(doc.name + ' 缺少正文或裁剪理由「' + title + '」')
  }
}

// Hash only the material presented by each checkpoint. Later stages can fill in
// their sections without invalidating earlier decisions. Keep fenced UML sources.
function stageDigests(main, report, parts, fingerprint, structured) {
  function body(doc, title, stopAtContracts = false) {
    const heading = doc.headings.find(h => h.level === 2 && h.title === title)
    if (!heading) return ''
    const end = doc.headings.find(h => h.line > heading.line &&
      (h.level <= 2 || (stopAtContracts && h.level === 3 && h.title === '契约索引')))
    return doc.text.split(/\r?\n/).slice(heading.line-1, end ? end.line-1 : undefined).join('\n').trim()
  }
  const baseline = [main.meta.design_id, parts.filter(([kind]) => kind === 'source')]
  const digests = phases.slice(0,4).map((title,i) => {
    // Version 1.1 embedded the contract index at the end of chapter four.
    baseline.push(body(main,title,!structured && i===3))
    return sha(JSON.stringify(baseline))
  })
  // Include both the inline and multi-file variants of detailed design.
  const delivery = main.headings.find(h => h.level === 2 && h.title === phases[5])
  const draft = main.headings.filter(h => h.level === 2 && h !== delivery)
    .map(h => body(main,h.title))
  digests.push(sha(JSON.stringify([baseline,draft,parts.filter(([kind,name]) =>
    kind === 'design' && name !== 'design.md')])))
  digests.push(sha(JSON.stringify([fingerprint,...evidenceChapters.map(title => body(report,title))])))
  return digests
}

export function inspect(root, {stage, final: finalRequested, context, fingerprintOnly, impact, saveBaseline}) {
  let final = finalRequested
  const errors = [], warnings = [], docs = new Map()
  const fail = m => { errors.push(m) }
  const warn = m => { warnings.push(m) }
  const checkPlaceholders = (doc,before) => {
    const text = before ? doc.text.split('\n',before-1).join('\n') : doc.text
    if (/\{\{[^\n{}]+\}\}|^\s*(?:TODO|TBD|待填写|待补充)\s*$/im.test(text))
      fail(doc.name + ' 有未清理的占位符')
  }
  const focus = context ? 'BC-' + context.toUpperCase().replace(/^BC-/, '') : ''
  const read = (name, type) => {
    const path = join(root, name)
    let text = ''
    try {
      if (!lstatSync(path).isFile()) throw new Error('不是普通文件')
      text = readFileSync(path,'utf8')
    } catch (e) { fail(name + ' 无法读取 ' + (e.code ?? e.message)) }
    const doc = { name, path, text, ...parseMarkdown(text) }
    docs.set(name,doc)
    if (doc.meta.document_type !== type) fail(name + ' 缺少正确的 document_type ' + type)
    for (const issue of doc.issues) fail(name + ' ' + issue)
    // Legacy designs may already have explicit aliases for bare ID headings.
    const collision = docs.get('design.md')?.meta.design_layout === '2' ? fail : warn
    for (const issue of doc.anchorCollisions) collision(name + ' ' + issue)
    if (final) checkPlaceholders(doc)
    if (!fingerprintOnly && !impact) {
      const links = (focus || stage < 5) && !name.startsWith('contexts/')
        ? doc.links.filter(l => !l.target.startsWith('contexts/')) : doc.links
      for (const issue of checkLinks(path, {...doc, links})) fail(name + ' ' + issue)
    }
    return doc
  }

  // Match tables by required column names; preserve additional project columns.
  function table(doc, keys, {pattern, empty=false, repeat=false, chapter} = {}) {
    const names = keys.split(' ')
    const found = doc.tables.filter(t => names.every(k => t.columns.includes(k)))
    const label = doc.name + ' 「' + keys + '」'
    if (found.length !== 1) { fail(label + ' 需要唯一表格'); return [] }
    const {columns, rows, line} = found[0]
    if (chapter && structured && chapterAt(doc,line)!==chapter)
      fail(label+' 应放在「'+chapter+'」')
    if (new Set(columns).size !== columns.length) fail(label + ' 表头重复')
    if (!empty && !rows.length) fail(label + ' 不能为空')
    const seen = new Set()
    return rows.map((row,i) => {
      const cells = names.map(k => row[columns.indexOf(k)] ?? '')
      const id = cells[0]
      const pos = doc.name + ':' + (line+2+i)
      if (cells.some(v => !v)) fail(pos + ' 缺少必要单元格')
      if (pattern && !pattern.test(id)) fail(pos + ' 编号错误 ' + id)
      if (!repeat && seen.has(id)) fail(pos + ' 重复定义 ' + id)
      if (final && !empty && cells.some(blank)) fail(pos + ' 仍有未完成内容')
      seen.add(id)
      return cells
    })
  }
  const main = read('design.md','technical-design')
  const structured = main.meta.design_layout === '2'
  if (main.meta.design_layout !== undefined && !structured) fail('design.md 的 design_layout 版本未知')
  const {design_id: id, version, status} = main.meta
  if (!id || !version || ![...submitted,'设计中','评审修改中'].includes(status))
    fail('design.md 需要 design_id、version 和有效 status')
  const sources = new Map(), sourcePaths = new Map()
  for (const [key,cell] of table(main,'依据 文件或快照',{chapter:phases[0]})) {
    const name = target(cell)
    sourcePaths.set(key,name)
    if (name === '内嵌') { sources.set(key,''); continue }
    if (isAbsolute(name) || /^(?:\w+:|#)/.test(name) || /^(?:\.\/)?(?:progress|verification|design)\.md$/.test(name)) {
      fail(key + ' 应使用独立的相对文件路径，或把已确认基线写入正文并标「内嵌」'); continue
    }
    try {
      const file = join(root,name)
      if (!statSync(file).isFile()) throw Error()
      sources.set(key, readFileSync(file))
    } catch { fail('无法读取依据 ' + key + ' ' + name) }
  }
  const requirements = new Set()
  const baselines = table(main,'需求 依据 验收结果',{pattern:/^(?:ACC|REQ)-\d+$/,chapter:phases[0]})
  for (const [req,key] of baselines) {
    requirements.add(req)
    const source = sources.get(key)
    if (source === undefined) fail(req + ' 引用未知依据 ' + key)
    else if (req.startsWith('ACC-') && source && !new RegExp('\\b'+req+'\\b').test(source.toString()))
      fail(req + ' 未见于原文 ' + key)
  }
  // Fingerprint raw design bodies and source bytes, excluding lifecycle-only fields.
  const files = ['design.md']
  const dir = join(root,'contexts')
  if (existsSync(dir)) {
    if (!lstatSync(dir).isDirectory()) fail('contexts 应为目录')
    else for (const f of readdirSync(dir).sort()) if (f.endsWith('.md')) files.push('contexts/'+f)
  }
  const parts = [...sources].map(([key,buf]) => ['source',key,sha(buf)])
  const contextText = new Map()
  for (const f of files) {
    if (f === 'design.md') {
      parts.push(['design',f,sha(withStatus(main.text,''))])
    } else {
      const path = join(root,f)
      if (!lstatSync(path).isFile()) { fail(f+' 不是普通文件'); continue }
      const data = readFileSync(path)
      if (impact || saveBaseline) contextText.set(f,data.toString())
      parts.push(['design',f,sha(data)])
    }
  }
  const fingerprint = sha(JSON.stringify(parts))
  if (fingerprintOnly) return {errors,warnings,fingerprint}

  // An upstream document may also cover future deliveries. Require a disposition
  // for unmatched numbered criteria, without imposing our schema on the PRD.
  const outside = new Set()
  for (const key of new Set(baselines.map(r => r[1]))) {
    const numbered = sources.get(key)?.toString().match(/\bACC-\d+\b/g) ?? []
    const accounted = new Set(baselines.filter(r => r[1]===key)
      .flatMap(([id,,text])=>[id,...(text.match(/\bACC-\d+\b/g)??[])]))
    for (const req of numbered) if (!accounted.has(req)) outside.add(req)
  }
  if (outside.size) warn('来源中另有验收编号，请核对范围并在 V01 或 V02 说明 '+[...outside].join('、'))

  const progress = read('progress.md','progress')
  const stages = table(progress,'阶段 状态 对照结论与依据',{pattern:/^[1-6]$/})
  const confirmations = table(progress,'确认阶段 阶段指纹 人工结论 确认依据',
    {pattern:/^[1-6]$/,empty:true,repeat:true})
  const current = stages.find(r => Number(r[0]) === stage)?.[1]
  // Run the substantive final checks before asking the human about stage 6.
  const waiting = current === '待确认' && !focus && !impact
  const requireAll = final || submitted.has(status)
  if (stage === 6 && waiting && !final) {
    final = true
    for (const doc of [main,progress]) checkPlaceholders(doc)
  }
  const report = read('verification.md','verification')
  const digests = stageDigests(main,report,parts,fingerprint,structured)
  const latest = new Map()
  for (const [index,[number,digest,verdict,evidence]] of confirmations.entries()) {
    if (!/^[a-f0-9]{64}$/.test(digest) || !['确认','退回'].includes(verdict) ||
        blank(evidence) || /^(?:待确认|未确认|无|自动通过|AI 确认|已确认|确认|通过)$/i.test(evidence))
      fail('阶段 '+number+' 缺少有效的阶段指纹、人工结论或确认依据')
    latest.set(Number(number),{index,digest,verdict})
  }
  const change = revision({main,progress,report,parts,contextText,sourcePaths,sources,digests,fingerprint,structured,
    confirmations,latest,fail,impact,saveBaseline,stage,final,requireAll,waiting,current,focus})
  if (impact) return {errors,warnings,change}
  if (change?.deliveryDigest) digests[5] = change.deliveryDigest
  const block = managedBlock(report, fail)
  if (structured) {
    // Check only the material ready for confirmation. Future chapters remain scaffolding.
    const through = final || waiting || current==='已完成' ? stage : 0
    const nextChapter = checkLayout(main,fail,{through})
    if (through && !final) checkPlaceholders(main,nextChapter)
  } else {
    for (let i=0;i<stage;i++) if (i!==4) section(main,phases[i],fail,final)
  }
  const quality = table(main,'质量约束 目标与来源 验证方法',{pattern:/^NFR-\d+$/,empty:!final,chapter:phases[0]})
  const issues = table(progress,'问题 影响 状态 依据与处理',{empty:true,pattern:/^OPEN-\d+$/})
  for (const [code,impact,resolution,note] of issues) {
    if (!['阻塞送审','阻塞实施','跟进'].includes(impact) ||
        !['未解决','已解决'].includes(resolution) || blank(note)) fail(code+' 缺少有效影响、状态或处理说明')
    if (resolution === '已解决') continue
    if (((final || waiting) && impact === '阻塞送审') || (final && impact === '阻塞实施' && status==='可实施'))
      fail(code+' 未解决，'+impact)
    else warn(code+' '+impact+'，处理意见见 progress.md')
  }
  let previous = -1
  for (let i=1; i<=6; i++) {
    const [,state,note] = stages.find(r => Number(r[0]) === i) ?? []
    if (!states.includes(state) && state !== '待确认') fail('缺少有效阶段状态 '+i)
    if (['待确认','已完成'].includes(state) && blank(note)) fail('阶段 '+i+' 缺少需求对照依据')
    if (requireAll || i<stage || (i===stage && !focus && state==='已完成')) {
      const record = latest.get(i)
      if (state!=='已完成' || record?.verdict!=='确认')
        fail('阶段 '+i+' 尚未完成人工确认，不能进入后续阶段或送审')
      else if (change?.carried.has(i)) continue
      else if (record.digest!==digests[i-1] || record.index<=previous)
        fail('阶段 '+i+' 人工确认已失效，请核对阶段指纹和确认顺序后重新确认')
      if (record) previous = record.index
    } else if (i===stage) {
      if (state==='未设计') fail('阶段 '+i+' 尚无可供检查的记录')
      else if (!waiting && !focus) warn('阶段 '+i+' 局部检查，不能代替整阶段人工确认')
    }
  }
  const uses = stage>=2 ? table(main,'用例 类型 场景目标 需求',{pattern:/^UC-\d+$/,chapter:phases[1]}) : []
  const contexts = new Map()
  if (stage>=3) {
    for (const [bc,,cell] of table(main,'上下文 职责 详设',{pattern:/^BC-[A-Z][A-Z0-9-]*$/,chapter:phases[2]})) {
      const f = cell==='本文' ? 'design.md' : target(cell)
      if (structured && (f==='design.md' || f===cell))
        fail(bc+' 需要链接独立的上下文详设 contexts/<slug>.md')
      if (f !== 'design.md' && !/^contexts\/[a-z0-9][a-z0-9-]*\.md$/.test(f)) {
        fail('详设应为'+(structured ? '' : '「本文」或')+' contexts/<slug>.md '+bc); continue
      }
      if ([...contexts.values()].includes(f)) fail('详设重复使用 '+f)
      contexts.set(bc,f)
    }
    if (focus && !contexts.has(focus)) fail('未知上下文 '+focus)
    if (contexts.size>1 && [...contexts.values()].includes('design.md')) fail('合并详设仅适用于单一上下文')
  }
  const decisions = stage>=4 ? table(main,'决策 依据与取舍 结论',{pattern:/^DEC-\d+$/,empty:true,chapter:phases[3]}) : []
  const contracts = stage>=5 ? table(main,'契约 类型 提供方 使用方 定义',
    {pattern:/^CT-[A-Z][A-Z0-9-]*-\d+$/,empty:true,chapter:phases[4]}) : []
  if (stage>=5) {
    const progressRows = table(progress,'上下文 进度 下一步或依据')
    for (const [bc,state,note] of progressRows) {
      if (!contexts.has(bc) || !states.includes(state) ||
          ((final || waiting || (!focus && current==='已完成')) && (state!=='已完成'||blank(note))))
        fail('上下文进度无效或未完成 '+bc)
    }
    for (const [bc,name] of contexts) {
      if (focus && bc!==focus) continue
      if (!progressRows.some(r => r[0]===bc)) fail('缺少上下文进度 '+bc)
      if (name === 'design.md') continue
      if (structured && !main.links.some(l => l.target===name &&
          chapterAt(main,l.line)===phases[4]))
        fail('第五章缺少上下文实施约定链接 '+bc)
      const doc = read(name,'context')
      if (doc.meta.context_id!==bc) fail(name+' 上下文编号不符 '+bc)
      if (structured) {
        const complete = final || waiting || progressRows.some(([id,state]) => id===bc && state==='已完成')
        checkLayout(doc,fail,{context:true,complete})
        if (complete && !final) checkPlaceholders(doc)
      } else section(doc,'场景详设',fail)
    }
    if (!focus) for (const f of files.slice(1))
      if (![...contexts.values()].includes(f)) fail('未登记的详设文件 '+f)
  }
  const traces = stage>=6 ? table(report,'需求 用例 上下文 场景 验证',{repeat:true}) : []
  const definitions = checkTrace({main,docs,contexts,requirements,uses,contracts,traces,stage,final,focus,structured,fail})
  if (stage>=6) {
    const coverage = table(main,'维度 处理 说明或依据',{chapter:phases[5]})
    for (const key of dimensions)
      if (!coverage.some(r => r[0] === key)) fail('缺少维度说明 '+key)
    for (const [key,mode,reason] of coverage)
      if (!['完整设计','增量设计','引用复用','不适用'].includes(mode)||blank(reason)) fail('裁剪方式或依据无效 '+key)
    const items = table(report,'检查 结论 证据或理由',{pattern:/^V(?:0[1-9]|1[0-2])$/})
    if (items.length !== 12) fail('需要完整的 V01 到 V12')
    if (final) {
      const scope = new Set(items.filter(([k])=>k==='V01'||k==='V02')
        .flatMap(r => r[2].match(/\bACC-\d+\b/g)??[]))
      for (const id of outside) if (!scope.has(id)) fail(id+' 需要纳入需求或在 V01/V02 写明范围外依据')
      const declared = new Set([...contexts.keys(), ...[...quality,...issues,...decisions,...uses].map(r=>r[0])])
      const bodies = [main,...[...docs.values()].filter(d=>d.name.startsWith('contexts/'))]
      for (const id of definitions) declared.add(id)
      for (const d of bodies) {
        const ids = d.plain.match(/\b(?:(?:UC|NFR|VT|DEC|OPEN)-\d+|(?:SC|CT)-[A-Z][A-Z0-9-]*-\d+|BC-[A-Z][A-Z0-9-]*)\b/g)
        for (const id of new Set(ids)) if (!declared.has(id)) fail(d.name+' 引用了未定义的编号 '+id)
      }
    }
    for (const [key,result,evidence] of items) {
      if (!['通过','不适用','无法判定','不通过'].includes(result)) fail(key+' 未知结论')
      if (final && (blank(evidence) || result==='不通过' || result==='无法判定')) fail(key+' 需补充证据或修正')
    }
    for (const title of ['场景推演','AI 实施模拟','验证结论']) section(report,title,fail,final)
    for (const title of ['需求基线、版本与已确认决策引用','变更、受影响内容与下一步']) section(progress,title,fail,final)
  }

  const reviews = table(report,'评审版本 设计指纹 结论 确认依据',{empty:true,repeat:true})
  const receipt = block?.body.match(/^送审凭据 ([a-f0-9]{64})$/m)?.[1]
  if (final || submitted.has(status)) {
    if (report.meta.checked !== fingerprint) fail('内容复核指纹与当前设计不符，请核对需求与设计变化后重新校验')
    if (submitted.has(status) && receipt !== fingerprint)
      fail('缺少当前版本的实际送审凭据，请在设计中或评审修改中执行 --final --submit')
    if (['评审通过','可实施'].includes(status)) {
      const current = reviews.filter(([v,h])=>v===version && h===fingerprint).at(-1)
      const [, ,result,evidence] = current ?? []
      if (!['通过','沿用通过'].includes(result) || blank(evidence)) fail('缺少当前版本、指纹对应的人工评审通过记录')
      if (result==='沿用通过') {
        if (change?.plan && change.plan.level!=='L0') fail('实质修订需要新的整体技术评审结论')
        const origin = evidence.match(/\b[a-f0-9]{64}\b/)?.[0]
        const last = reviews.filter(([v,h])=>v===version && h===origin).at(-1)
        if (!last || origin===fingerprint || last[2]!=='通过' || blank(last[3]) ||
            blank(evidence.replace(origin,'').trim()))
          fail('仅非实质变更可沿用同版结论，需引用仍有效的原通过指纹并说明依据')
      }
    }
  }
  return {errors,warnings,fingerprint,status,main,progress,report,block,receipt,change,
    stageDigest: digests[stage-1], current,
    summary: `需求 ${requirements.size}，用例 ${uses.length}，上下文 ${contexts.size}，质量约束 ${quality.length}，追溯 ${traces.length}`}
}

import { createHash } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import { parseMarkdown } from './markdown.mjs'
import { phases } from './layout.mjs'

export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const evidenceChapters = ['验证范围与依据','需求追溯','内容校验','场景推演','AI 实施模拟','风险与遗留问题']
const ids = text => [...new Set(text.toUpperCase().match(/\b(?:(?:ACC|REQ|UC|DEC|NFR|VT)-\d+|(?:SC|CT)-[A-Z][A-Z0-9-]*-\d+|BC-[A-Z][A-Z0-9-]*)\b/g) ?? [])]

export function rows(doc, names) {
  const keys = names.split(' ')
  return doc.tables.filter(t => keys.every(key => t.columns.includes(key)))
    .flatMap(t => t.rows.map(row => keys.map(key => row[t.columns.indexOf(key)] ?? '')))
}

function section(doc, heading, top = 2, lines = doc.text.split('\n')) {
  const end = doc.headings.find(h => h.line > heading.line && h.level <= top)
  return lines.slice(heading.line-1,end ? end.line-1 : undefined).join('\n').trim()
}

// Store object hashes and explicit references, never a copy of the PRD or design prose.
function indexTopics(doc, path, topics) {
  const lines = doc.text.split('\n')
  for (const h of doc.headings) {
    if (h.level < 2 || h.level > 4) continue
    const id = ids(h.title).find(id => /^(SC|CT|VT)-/.test(id))
    if (h.level === 4 && !id) continue
    const prefix = path+'#'+h.title
    let key = prefix
    for (let n=1; Object.hasOwn(topics,key); n++) key = prefix+'-'+n
    const body = section(doc,h,h.level,lines)
    topics[key] = [hash(body),ids(body)]
  }
}

function indexRows(main,sourceText,topics) {
  for (const names of ['需求 依据 验收结果','用例 类型 场景目标 需求','上下文 职责 详设',
    '决策 依据与取舍 结论','质量约束 目标与来源 验证方法','契约 类型 提供方 使用方 定义']) {
    for (const row of rows(main,names)) topics['design.md#'+row[0]] = [hash(row),ids(row.join(' '))]
  }
  for (const [key,buf] of sourceText) {
    const numbered = new Map()
    for (const line of buf.toString().split(/\r?\n/)) {
      for (const id of ids(line).filter(id => /^(ACC|REQ)-/.test(id)))
        numbered.set(id,[...(numbered.get(id) ?? []),line])
    }
    for (const [id,lines] of numbered) topics['依据 '+key+'#'+id] = [hash(lines),[id]]
  }
}

export function snapshot({main,report,parts,contextText,digests,fingerprint,structured,sourcePaths,
  sources,impact,saveBaseline}) {
  const chapters = main.headings.filter(h => h.level === 2)
  const chapter = name => chapters.filter(h => h.title === name).map(h => section(main,h))
  const sourceHashes = parts.filter(([kind]) => kind === 'source')
  const contexts = parts.filter(([kind,name]) => kind === 'design' && name !== 'design.md')
  const legacy = chapters.filter(h => !phases.includes(h.title)).map(h => section(main,h))
  const local = phases.map(name => chapter(name))
  local[0].push(sourceHashes)
  if (!structured) {
    // Inline designs stored their contract index inside the fourth chapter.
    const cut = main.headings.find(h => h.level===3 && h.title==='契约索引')
    const fourth = chapters.find(h => h.title===phases[3])
    if (cut && fourth && chapters.filter(h => h.line<cut.line).at(-1)===fourth) {
      local[3] = [main.text.split('\n').slice(fourth.line-1,cut.line-1).join('\n').trim()]
      local[4].push(section(main,cut))
    }
  }
  local[4].push(legacy,contexts)
  local[5].push(rows(report,'需求 用例 上下文 场景 验证'))
  const topics = {}
  if (impact || saveBaseline) {
    indexTopics(main,'design.md',topics)
    for (const [name,text] of contextText) indexTopics({text,...parseMarkdown(text)},name,topics)
    indexRows(main,sources,topics)
  }
  const files = Object.fromEntries(parts.map(([kind,key,digest]) =>
    [kind === 'source' ? '依据 '+key+' '+sourcePaths.get(key) : key,digest]))
  const evidenceSections = report.headings.filter(h => h.level===2 && evidenceChapters.includes(h.title))
  files['verification.md（验证证据）'] = hash(evidenceSections.map(h => section(report,h)))
  if (impact || saveBaseline) for (const heading of evidenceSections) {
    const body = section(report,heading)
    topics['verification.md#'+heading.title] = [hash(body),ids(body)]
  }
  const items = rows(report,'检查 结论 证据或理由')
  const verdicts = Object.fromEntries(items.map(([id,result]) => [id,result]))
  const evidence = Object.fromEntries(items.map(row => [row[0],hash(row)]))
  const evidenceRefs = Object.fromEntries(items.map(([id,,note]) => [id,ids(note)]))
  const relations = [
    ...rows(report,'需求 用例 上下文 场景 验证'),
    ...rows(main,'契约 类型 提供方 使用方 定义'),
    ...rows(main,'用例 类型 场景目标 需求')
  ].map(row => ids(row.join(' ')))
  return {id:main.meta.design_id,version:main.meta.version,fingerprint,files,topics,relations,evidence,verdicts,evidenceRefs,
    stages:local.map(hash),bindings:digests}
}

const marker = '<!-- design-baseline:'
export function loadBaselines(progress,fail) {
  const history = new Map()
  let parent
  for (const line of progress.text.split(/\r?\n/)) {
    if (!line.startsWith(marker)) continue
    try {
      const [,key,data] = /^<!-- design-baseline:([a-f0-9]{16}) ([\w+/=]+) -->$/.exec(line)
      const base = JSON.parse(inflateSync(Buffer.from(data,'base64'),{maxOutputLength:32*1024*1024}))
      if (hash(base).slice(0,16)!==key || base.parent!==parent ||
          base.bindings.length!==6 || base.stages.length!==6 || base.count<6 || history.has(key)) throw Error()
      history.set(key,base)
      parent = key
    } catch {
      fail('progress.md 修订基线损坏或历史顺序错误，请恢复原记录')
    }
  }
  return history
}

export function encodeBaseline(base) {
  const key = hash(base).slice(0,16)
  const json = Buffer.from(JSON.stringify(base))
  if (json.length>32*1024*1024) throw Error('基线索引超过 32 MiB，请核对设计范围')
  const data = deflateSync(json).toString('base64')
  return {key,line:marker+key+' '+data+' -->'}
}

export function differences(before,after) {
  return [...new Set([...Object.keys(before),...Object.keys(after)])]
    .filter(key => before[key] !== after[key])
}

export function describeImpact(base,now) {
  if (!base) return ['缺少已核验的修订基线，无法定位文件和对象差异。请核对历史版本，按原确认规则复查。']
  const lines = ['原版本 '+base.version+'，原指纹 '+base.fingerprint]
  const list = (label,values) => lines.push(label+' '+(values.join('、') || '无'))
  list('变化文件',differences(base.files,now.files))
  list('阶段自身变化',differences(base.stages,now.stages).map(i => Number(i)+1))
  const changed = new Set()
  const sections = new Set()
  for (const key of new Set([...Object.keys(base.topics),...Object.keys(now.topics)])) {
    const old = base.topics[key], current = now.topics[key]
    if (old?.[0]===current?.[0]) continue
    sections.add((!current?'删除 ':!old?'新增 ':'修改 ')+key)
    for (const id of ids(key)) changed.add(id)
  }
  list('章节和对象',[...sections])
  // Trace downstream only. A sibling scenario that happens to share an
  // upstream requirement is not automatically affected by a local change.
  const links = new Set(), consumers = new Set(), affected = new Set(changed)
  const trace = [...base.relations,...now.relations]
  for (const group of trace) {
    if (!group.some(id => changed.has(id))) continue
    links.add(group.join(' → '))
    const start = group.findIndex(id => changed.has(id))
    for (const id of group.slice(start)) {
      if (!id.startsWith('BC-')) affected.add(id)
    }
  }
  const evidence = new Set()
  for (const doc of [base,now]) {
    for (const [name,[,refs]] of Object.entries(doc.topics)) {
      if (!refs.some(id => affected.has(id))) continue
      const object = ids(name)[0]
      if (object && !affected.has(object)) consumers.add(name)
      if (!object && name.startsWith('contexts/') && refs.some(id => changed.has(id)))
        consumers.add(name)
    }
    for (const [v,refs] of Object.entries(doc.evidenceRefs ?? {})) {
      if (refs.some(id => affected.has(id))) evidence.add(v)
    }
  }
  list('显式关联候选',[...links])
  list('引用方候选',[...consumers])
  list('需核对适用性的原证据',[...evidence].sort())
  list('V 项证据变化',differences(base.evidence,now.evidence))
  list('原确认绑定变化',differences(base.bindings,now.bindings).map(i => Number(i)+1))
  return lines
}

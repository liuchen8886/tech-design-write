// The six system chapters are also the boundaries for stage confirmation.
export const phases = [
  '需求基线', '业务架构与行为', '领域与系统上下文', '技术架构与选型',
  '上下文详细设计与实施规范', '交付与验证'
]
const contextChapters = [
  '职责与边界', '业务规则与核心机制', '场景详设', '领域模型与状态',
  '数据模型与持久化', '接口契约', '质量约束与实施验证'
]
const navColumns = ['章节','阅读重点','常用索引']
const same = (a,b) => a.length === b.length && a.every((value,i) => value === b[i])

export function chapterAt(doc,line) {
  return doc.headings.filter(h => h.level === 2 && h.line < line).at(-1)?.title
}

// A heading, an empty table header or an anchor for the next topic is not content.
export function hasContent(doc,from,to,{allowDiagram=false}={}) {
  if (allowDiagram && doc.diagrams.some(line => line>from && (!to || line<to))) return true
  const lines = doc.plain.split('\n')
  const tableHeaders = new Set(doc.tables.flatMap(t => [t.line,t.line+1]))
  return lines.slice(from,to ? to-1 : undefined).some((line,i) => {
    const value = line.replace(/<a\b[^>]*>\s*<\/a>/gi,'').trim()
    return value && !/^#/.test(value) && !tableHeaders.has(from+i+1) &&
      !/^(?:未设计|待填写|待补充|TODO|TBD|[-—]+|\{\{.*\}\})$/i.test(value)
  })
}

// Return the first line outside the current review scope, or undefined at EOF.
export function checkLayout(doc, fail, {context=false, through=0, complete=false} = {}) {
  const error = message => fail(doc.name+' '+message)
  const chapters = context ? contextChapters : phases
  const count = complete ? chapters.length : through
  const headings = doc.headings
  const first = headings[0]
  const sections = headings.filter(h => h.level === 2)
  if (!same(sections.map(h => h.title),chapters))
    error('二级标题名称及顺序应为 '+chapters.join(' → '))
  if (first?.level !== 1 || headings.filter(h => h.level === 1).length !== 1)
    error('文档头需要唯一 H1 文档名称')
  else if (!doc.frontmatterEnd || hasContent(doc,doc.frontmatterEnd,first.line,{allowDiagram:true}))
    error('YAML 元数据之后须先写 H1 文档名称')
  for (const [i,h] of headings.entries()) {
    if (h.level > 5 || h.level > (headings[i-1]?.level ?? 0)+1)
      error('第 '+h.line+' 行标题层级跳级或超过 H5')
  }
  const navigation = doc.tables.filter(t => same(t.columns,navColumns))
  const nav = navigation[0]
  if (navigation.length !== 1 || !(first?.line < nav?.line && nav.line < sections[0]?.line)) {
    error('H1 和正文之间需要唯一的三列导航表「章节、阅读重点、常用索引」')
  } else {
    if (!hasContent(doc,first.line,nav.line) || headings[1] !== sections[0])
      error('H1 后需先说明文档定位和设计依据，再列导航与关联文档')
    if (nav.rows.length !== chapters.length || nav.rows.some(([label,key,entry],i) =>
      !key || !entry || label !== '['+chapters[i]+'](#'+chapters[i]+')'))
      error('导航表须按正文顺序逐章链接 H2，并填写阅读重点和常用索引')
    const links = doc.links.filter(l => l.line > nav.line+1+nav.rows.length && l.line < sections[0].line)
    const prefix = context ? '../' : ''
    if (!links.some(l => l.target === prefix+'verification.md#技术评审记录') ||
        !links.some(l => context ? /^\.\.\/design\.md(?:#|$)/.test(l.target) :
          /^(?:#上下文详细设计与实施约定|contexts\/|progress\.md|verification\.md(?:#需求追溯)?$)/.test(l.target)))
      error('导航表后须链接关联设计文档和技术评审记录')
  }
  for (const [i,h] of sections.slice(0,count).entries()) {
    if (!hasContent(doc,h.line,sections[i+1]?.line,{allowDiagram:true}))
      error('缺少正文或裁剪理由「'+h.title+'」')
  }
  return sections[count]?.line
}

// A contract or scene may contain subheadings. Its stable anchor must travel
// with the heading when the name changes, even if old aliases are kept.
export function checkStableAnchor(doc,heading,id,fail) {
  const anchor = id.toLowerCase()
  const line = doc.explicitAnchors.get(anchor)
  const gap = doc.text.split('\n').slice(line-1,heading.line-1).join('\n')
  if (!line || line >= heading.line || gap.replace(/<a\b[^>]*>\s*<\/a>/gi,'').trim())
    fail(doc.name+' 第 '+heading.line+' 行 '+id+' 标题前缺少对应的稳定锚点 #'+anchor+' 或锚点错位')
}

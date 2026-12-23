import { chapterAt, checkStableAnchor, hasContent, phases } from './layout.mjs'

const ids = (value = '') => value.split(/[,，]/).map(s => s.trim())
const localId = /^(SC|CT)-([A-Z][A-Z0-9-]*)-\d+$/
const owner = id => 'BC-' + localId.exec(id)?.[2]

export function checkTrace({ main, docs, contexts, requirements, uses, contracts, traces, stage, final, focus, structured, fail }) {
  if (stage < 2 && !final && !focus) return
  const byUse = new Map()
  const covered = new Set()
  for (const [uc, type, , refs] of uses) {
    if (!['外显', '支撑'].includes(type)) fail(`${uc} 类型应为外显或支撑`)
    const list = new Set(ids(refs))
    byUse.set(uc, list)
    for (const req of list) {
      if (!requirements.has(req)) fail(`${uc} 引用了不存在的需求 ${req}`)
      covered.add(req)
    }
  }
  for (const req of requirements) if (!covered.has(req)) fail(`需求 ${req} 缺少用例`)
  if (stage < 5 && !final && !focus) return

  const full = !focus && (final || stage >= 6)
  const definitions = new Set(), withScenarios = new Set()
  const selected = focus ? [focus] : [...contexts.keys()]
  const files = new Set(selected.map(bc => contexts.get(bc)))
  if (full || structured) files.add('design.md')
  for (const file of files) {
    const doc = file === 'design.md' ? main : docs.get(file)
    if (!doc) continue // Missing files are reported by the document checker.
    for (const [index, heading] of doc.headings.entries()) {
      const { title, line, level } = heading
      const named = /^(.+?)（((?:SC|CT|VT)-[^（）]+)）$/.exec(title)
      const id = named?.[2] ?? title
      const at = `${file} 第 ${line} 行`
      if (/^VT-/.test(id)) {
        if (!full) continue
        if (file !== 'design.md' || level !== 4 || !/^VT-\d+$/.test(id) ||
            (structured && chapterAt(doc,line) !== phases[5])) {
          fail(`${at} 验证场景须在 design.md 交付与验证中用 H4 定义 VT 编号`)
          continue
        }
      } else if (/^(SC|CT)-/.test(id)) {
        if (level !== 3 || !localId.test(id)) {
          fail(`${at} 场景或契约须用 H3 和有效的 SC 或 CT 编号定义`)
          continue
        }
        if (structured) {
          const chapter = id.startsWith('SC-') ? '场景详设' : '接口契约'
          if (!named || !named[1].trim()) fail(`${at} 需要语义标题「名称（${id}）」`)
          if (file === 'design.md' || chapterAt(doc,line) !== chapter)
            fail(`${at} ${id} 应放在上下文的「${chapter}」`)
        }
        const bc = owner(id)
        if (focus && focus !== bc && file==='design.md' && !structured) continue
        if (contexts.get(bc) !== file) fail(`${at} ${id} 应定义在 ${bc} 的详设中`)
        if (id.startsWith('SC-')) withScenarios.add(bc)
      } else {
        if (structured && /\b(?:SC|CT)-[A-Z][A-Z0-9-]*-\d+\b/.test(title))
          fail(`${at} 请用语义标题「名称（SC 或 CT 编号）」`)
        continue
      }
      if (named && (structured || doc.explicitAnchors.has(id.toLowerCase())))
        checkStableAnchor(doc,heading,id,fail)
      if (definitions.has(id)) fail(`${at} 重复定义 ${id}`)
      definitions.add(id)
      const next = doc.headings.slice(index+1).find(h => h.level <= level)
      if (!hasContent(doc,line,next?.line)) fail(`${at} ${id} 缺少正文`)
    }
  }
  for (const bc of selected) if (!withScenarios.has(bc)) fail(`${bc} 缺少 SC 场景详设`)

  const consumers = new Map()
  for (const [ct, , provider, recipients, link = ''] of contracts) {
    const users = ids(recipients)
    if (focus && provider !== focus && !users.includes(focus)) continue
    consumers.set(ct, users)
    if (!contexts.has(provider) || owner(ct) !== provider) fail(`${ct} 提供方 ${provider} 与所属上下文不符`)
    for (const bc of users) {
      if (bc !== '外部' && !contexts.has(bc)) fail(`${ct} 使用方 ${bc} 不存在`)
    }
    if (focus && provider !== focus) continue
    if (!definitions.has(ct)) fail(`契约 ${ct} 缺少定义`)
    const source = contexts.get(provider)
    const target = /^\[[^\]]+\]\((?:\.\/)?([^)]+)\)$/.exec(link)?.[1]
    const expected = `${source === 'design.md' ? '' : source}#${ct.toLowerCase()}`
    if (target !== expected) fail(`${ct} 定义应链接到 ${expected}`)
  }
  // A contract used only by its owner need not be in the global index.
  for (const bc of selected) {
    const file = contexts.get(bc)
    if (file === 'design.md') continue
    const body = docs.get(file)?.plain ?? ''
    // Links such as [撤回事件](approval.md#ct-approval-001) carry the ID in the fragment.
    const refs = body.toUpperCase().match(/\bCT-[A-Z][A-Z0-9-]*-\d+\b/g)
    for (const ct of new Set(refs)) {
      if (owner(ct) === bc && !definitions.has(ct)) fail(`${bc} 引用了未定义的契约 ${ct}`)
      if (owner(ct) !== bc && !consumers.get(ct)?.includes(bc)) fail(`契约索引未列出 ${ct} 的使用方 ${bc}`)
    }
  }
  if (!full) return

  const mapped = new Set()
  for (const [req, uc, bc, sc, vt] of traces) {
    if (!byUse.get(uc)?.has(req)) fail(`需求追溯中 ${req} 与用例 ${uc} 不匹配`)
    if (!contexts.has(bc) || !sc?.startsWith('SC-') || owner(sc) !== bc || !definitions.has(sc)) {
      fail(`需求追溯中 ${bc} 与场景 ${sc} 不匹配`)
    }
    if (!vt?.startsWith('VT-') || !definitions.has(vt)) fail(`需求追溯引用未定义的验证场景 ${vt}`)
    mapped.add(`${req}/${uc}`).add(sc).add(vt)
  }
  for (const [uc, reqs] of byUse) {
    for (const req of reqs) if (!mapped.has(`${req}/${uc}`)) fail(`${req} 与 ${uc} 缺少需求追溯`)
  }
  for (const id of definitions) {
    if (!id.startsWith('CT-') && !mapped.has(id)) fail(`${id} 缺少需求追溯`)
  }
  return definitions
}

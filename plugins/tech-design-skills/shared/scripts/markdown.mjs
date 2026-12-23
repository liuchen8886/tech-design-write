import { readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'

// Only the skill's flat, single-line frontmatter is interpreted here.
function metadata(lines, issues) {
  const meta = {}
  if (lines[0]?.trimEnd() !== '---') return { meta, end: -1 }
  const end = lines.findIndex((s, i) => i > 0 && s.trimEnd() === '---')
  const first = lines.slice(1, end < 0 ? undefined : end).find(s => s.trim() && !s.startsWith('#'))
  if (!first || !/^[\w-]+\s*:/.test(first)) return { meta, end: -1 }
  if (end < 0) issues.push('第 1 行的文档元数据缺少结束标记 ---')
  for (let i = 1; i < end; i++) {
    if (!lines[i].trim() || lines[i].startsWith('#')) continue
    const pair = /^([\w-]+)\s*:\s*(.*?)\s*$/.exec(lines[i])
    if (!pair) {
      issues.push(`第 ${i + 1} 行的元数据应使用单行 key: value`)
      continue
    }
    const [, key, raw] = pair
    if (Object.hasOwn(meta, key)) issues.push(`第 ${i + 1} 行重复定义元数据 ${key}`)
    if (/^['"]/.test(raw) && (raw.length < 2 || raw.at(-1) !== raw[0])) {
      issues.push(`第 ${i + 1} 行的元数据 ${key} 缺少闭合引号`)
    }
    const value = raw.replace(/^(['"])(.*)\1$/, '$2')
    Object.defineProperty(meta, key, { value, enumerable: true, configurable: true })
  }
  return { meta, end }
}

function maskBlocks(lines, issues) {
  let fence, comment
  const diagrams = []
  const masked = lines.map((line, index) => {
    if (fence) {
      if (fence.close.test(line)) {
        // A model can be expressed entirely as a diagram. Keep its location,
        // while its contents stay out of the heading, link and ID parsers.
        if (fence.diagram && lines.slice(fence.line,index).some(s => s.trim()))
          diagrams.push(fence.line)
        fence = undefined
      }
      return ''
    }
    const open = !comment && /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (open) {
      fence = { line: index + 1, diagram: /^\s*(?:mermaid|plantuml|puml)\b/i.test(line.slice(open[0].length)),
        close: new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`) }
      return ''
    }
    let out = ''
    while (line) {
      if (comment) {
        const end = line.indexOf('-->')
        if (end < 0) break
        line = line.slice(end + 3)
        comment = undefined
      } else {
        // Literal delimiters in inline code (e.g. a report marker) are text.
        const start = line.replace(/(`+)[^`]*?\1/g, s => ' '.repeat(s.length)).indexOf('<!--')
        if (start < 0) return out + line
        out += line.slice(0, start)
        line = line.slice(start + 4)
        comment = index + 1
      }
    }
    return out
  })
  if (fence) issues.push(`第 ${fence.line} 行的代码围栏未闭合`)
  if (comment) issues.push(`第 ${comment} 行的 HTML 注释未闭合`)
  return { lines: masked, diagrams }
}

function cells(line) {
  // A separator is literal if preceded by an odd number of backslashes.
  const values = ['']
  const row = line.trim().replace(/^\|/, '')
  for (let i = 0; i < row.length; i++) {
    const char = row[i]
    if (char === '\\' && row[i + 1] === '|') values[values.length - 1] += row[++i]
    else if (char === '\\' && row[i + 1] === '\\') values[values.length - 1] += char + row[++i]
    else if (char !== '|') values[values.length - 1] += char
    else if (i + 1 < row.length) values.push('')
  }
  return values.map(s => s.trim())
}

function readTables(lines, start, issues) {
  const tables = []
  for (let i = start; i + 1 < lines.length; i++) {
    if (!lines[i].includes('|') || !lines[i + 1].includes('|')) continue
    const separator = cells(lines[i + 1])
    if (!separator.every(s => /^:?-+:?$/.test(s))) continue
    const columns = cells(lines[i])
    if (columns.length !== separator.length) issues.push(`第 ${i + 1} 行的表头与分隔行列数不一致`)
    const rows = []
    tables.push({ columns, rows, line: i + 1 })
    i++
    while (lines[i + 1]?.includes('|')) {
      const row = cells(lines[++i])
      if (row.length !== columns.length) issues.push(`第 ${i + 1} 行有 ${row.length} 列，表头有 ${columns.length} 列`)
      rows.push(row)
    }
  }
  // A blank line terminates a Markdown table. Never silently drop a detached blocker.
  const rows = new Set()
  for (const table of tables) {
    for (let i=0; i<table.rows.length+2; i++) rows.add(table.line - 1 + i)
  }
  for (let i=start; i<lines.length; i++) {
    if (!rows.has(i) && (/^\s*\|.*\|.*\|\s*$/.test(lines[i]) ||
        /^\s*\|?\s*OPEN-\d+\s*\|/.test(lines[i]) ||
        /\|\s*(?:阻塞送审|阻塞实施|跟进)\s*\|\s*(?:已解决|未解决)\s*\|/.test(lines[i]))) {
      issues.push(`第 ${i+1} 行脱离表格，检查多余空行或缺少的表头`)
    }
  }
  return tables
}

function linksIn(text, line) {
  const links = []
  const label = /(?<!\\)\[(?:\\.|[^\]\\])*\]\(\s*/g
  for (const match of text.matchAll(label)) {
    const start = match.index + match[0].length
    let end = start
    if (text[start] === '<') {
      end = text.indexOf('>', start + 1)
      if (end < 0) continue
      end++
    } else {
      let depth = 0
      while (end < text.length && !/\s/.test(text[end])) {
        if (text[end] === '\\') end++
        else if (text[end] === '(') depth++
        else if (text[end] === ')') {
          if (!depth) break
          depth--
        }
        end++
      }
    }
    if (!/^(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/.test(text.slice(end))) continue
    const target = text.slice(start, end).replace(/^<(.*)>$/, '$1').replace(/\\([\p{P}\p{S} ])/gu, '$1')
    links.push({ target, line })
  }
  return links
}

export function parseMarkdown(text) {
  const issues = [], headings = [], links = []
  const anchors = new Set(), explicitAnchors = new Map(), anchorCollisions = []
  const raw = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const { meta, end } = metadata(raw, issues)
  const { lines, diagrams } = maskBlocks(raw, issues)
  for (let i = end + 1; i < lines.length; i++) {
    const line = i + 1
    const prose = lines[i].replace(/(`+)[^`]*?\1/g, '')
    links.push(...linksIn(prose, line))
    for (const match of prose.matchAll(/<a\b[^>]*?\s(?:name|id)\s*=\s*["']([^"']+)["']/gi)) {
      if (anchors.has(match[1])) anchorCollisions.push(`第 ${line} 行重复锚点 ${match[1]}`)
      explicitAnchors.set(match[1],line)
      anchors.add(match[1])
    }
    const heading = /^ {0,3}(#{1,6})\s+(.+)/.exec(lines[i])
    if (!heading) continue
    const title = heading[2].replace(/\s+#+\s*$/, '').trim()
    headings.push({ level: heading[1].length, title, line })
    const slug = title.replace(/<[^>]*>/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replaceAll(' ', '-')
    let anchor = slug, suffix = 0
    if (explicitAnchors.has(slug)) anchorCollisions.push(`第 ${line} 行标题与显式锚点重复 ${slug}`)
    while (anchors.has(anchor)) anchor = slug + '-' + ++suffix
    anchors.add(anchor)
  }
  const tables = readTables(lines, end + 1, issues)
  return { meta, frontmatterEnd: end+1, headings, tables, links, anchors, explicitAnchors,
    anchorCollisions, diagrams, issues, plain: lines.join('\n') }
}

export function checkLinks(file, parsed) {
  const issues = []
  const known = new Map([[resolve(file), parsed.anchors]])
  for (const { target, line } of parsed.links) {
    if (/^[a-z][a-z0-9+.\-]*:/i.test(target) || isAbsolute(target)) continue
    try {
      const [source, ...fragments] = target.split('#')
      const relative = decodeURIComponent(source.split('?')[0])
      if (isAbsolute(relative)) continue
      const path = relative ? resolve(dirname(file), relative) : resolve(file)
      const anchor = decodeURIComponent(fragments.join('#'))
      if (!known.has(path)) {
        const stat = statSync(path)
        if (!anchor || !stat.isFile() || !/\.(?:md|markdown)$/i.test(path)) continue
        known.set(path, parseMarkdown(readFileSync(path, 'utf8')).anchors)
      }
      if (anchor && !known.get(path).has(anchor)) issues.push(`第 ${line} 行的链接缺少目标锚点 ${target}`)
    } catch (error) {
      const reason = error instanceof URIError ? '链接编码错误' : '无法访问链接目标'
      issues.push(`第 ${line} 行${reason} ${target}`)
    }
  }
  return issues
}

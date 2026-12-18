import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseMarkdown, checkLinks } from '../plugins/tech-design-skills/shared/scripts/markdown.mjs'

test('仅解析开头的平面元数据，保留字符串、BOM 后行号和重复字段诊断', () => {
  const parsed = parseMarkdown('\uFEFF---\r\nversion: "1.0"\r\ntitle: \'需求: 设计\'\r\n---\r\n# 标题')
  assert.deepEqual(parsed.meta, {version: '1.0', title: '需求: 设计'})
  assert.deepEqual(parsed.headings, [{level: 1, title: '标题', line: 5}])
  assert.deepEqual(parsed.issues, [])
  assert.match(parseMarkdown('---\nid: 1\nid: 2\n---').issues[0], /第 3 行.*重复.*id/)
  assert.match(parseMarkdown('---\nid: 1').issues[0], /缺少结束/)
  assert.deepEqual(parseMarkdown('---\n普通分隔线\n---\n# 标题').meta, {})
  assert.deepEqual(parseMarkdown('# 设计\n---\nid: 2\n---').meta, {})
})

test('示例代码、注释不贡献表格、标题和链接，屏蔽后仍可定位原始行', () => {
  const source = [
    '````md', '```', '## 示例', '[无](dead)', '| A |', '| --- |', '<!--', '````',
    '保留<!--', '[无](dead)', '-->正文', '~~~js', '# 代码', '~~~',
    '## 2.1 可用性 ###', '`[示例](dead)` [实际](#21-可用性)'
  ]
  const parsed = parseMarkdown(source.join('\n'))
  assert.deepEqual(parsed.issues, [])
  assert.equal(parsed.plain.split('\n').length, source.length)
  assert.deepEqual(parsed.links, [{target: '#21-可用性', line: 16}])
  assert.deepEqual(parsed.tables, [])
  assert.deepEqual(parsed.headings, [{level: 2, title: '2.1 可用性', line: 15}])
  assert.deepEqual(checkLinks('/no-file.md', parsed), [])
  assert.deepEqual(parseMarkdown('`<!--` 是注释起始符\n# 证明').issues, [])
  assert.match(parseMarkdown('<!-- 未闭合').issues[0], /注释/)
  assert.match(parseMarkdown('```').issues[0], /围栏/)
})

test('表格支持转义管道、表头对齐、空值和省略两侧管道', () => {
  const parsed = parseMarkdown([
    '| 编号 | 值 | 来源 |', '| :--- | ---: | :---: |',
    '| ACC-0001 | A \\| B | [PRD](#1) |', '| `编号` |  |  |', '',
    '上下文 | 契约', '--|--', 'BC-A | CT-A', '', '| X | Y |', '|--|--|', '| A |'
  ].join('\n'))
  assert.deepEqual(parsed.tables[0], {
    columns: ['编号','值','来源'], rows: [['ACC-0001','A | B','[PRD](#1)'],['`编号`','','']], line: 1
  })
  assert.deepEqual(parsed.tables[1], {columns: ['上下文','契约'], rows: [['BC-A','CT-A']], line: 6})
  assert.equal(parsed.issues.length, 1)
  assert.match(parsed.issues[0], /第 12 行/)
})

test('本页及跨文件锚点、编码路径、括号、图片、外链与错误定位', t => {
  const dir = mkdtempSync(join(tmpdir(), 'md-links-'))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  const file = join(dir, 'design.md')
  writeFileSync(join(dir, '审批 (V1).md'), '## 3\n## 撤回 API\n## 撤回 API\n<a id="CT-1"></a>')
  writeFileSync(join(dir, 'test(1).png'), '')
  const parsed = parseMarkdown([
    '# 1', '[当前](#1) [重复](<审批 (V1).md#撤回-api-1>)',
    '[编号](审批%20(V1).md#3 "标题") [转义](审批%20\\(V1\\).md#CT-1)',
    '![图](test(1).png) [中文](审批%20(V1).md#%E6%92%A4%E5%9B%9E-api)',
    '[外链](https://example.org/not-found) [省略协议](//example.org/path) [绝对](/no-such.md)',
    '[不存在](bad.md) [锚点](#2)', '[错误编码](%ZZ.md) ![图](lost.png)'
  ].join('\n'))
  assert.equal(parsed.links.length, 13)
  assert.deepEqual(checkLinks(file, parsed), [
    '第 6 行无法访问链接目标 bad.md', '第 6 行的链接缺少目标锚点 #2',
    '第 7 行链接编码错误 %ZZ.md', '第 7 行无法访问链接目标 lost.png'
  ])
})

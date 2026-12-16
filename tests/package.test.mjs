import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, mkdtempSync, rmSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { checkLinks, parseMarkdown } from '../scripts/markdown.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const temp = t => {
  const dir = mkdtempSync(join(tmpdir(),'tech design 临时项目-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('从入口可达全部指南与输出模板，引用可独立解析', () => {
  const seen = new Set()
  function walk(path) {
    if (seen.has(path)) return
    seen.add(path)
    const file = join(root,path)
    const md = parseMarkdown(readFileSync(file,'utf8'))
    assert.deepEqual([...md.issues,...checkLinks(file,md)],[],path)
    for (const {target} of md.links) {
      const link = target.split('#')[0]
      if (!link || link.includes(':') || !link.endsWith('.md')) continue
      const next = relative(root,resolve(dirname(file),link))
      assert.match(next,/^(?:references|assets\/templates)\//)
      walk(next)
    }
  }
  walk('SKILL.md')
  for (const dir of ['references','assets/templates']) {
    for (const file of readdirSync(join(root,dir))) if (file.endsWith('.md'))
      assert.ok(seen.has(dir+'/'+file),'无法从入口找到 '+file)
  }
})

test('零安装运行时可以在其他目录复核单上下文待评审样例', t => {
  const dir = temp(t)
  cpSync(join(root,'scripts'),join(dir,'tools'),{recursive:true})
  const result = spawnSync(process.execPath,['tools/design-check.mjs',join(root,'tests/fixtures/sorting'),'--final'],
    {cwd:dir,encoding:'utf8'})
  assert.equal(result.status,0,result.stdout+result.stderr)
  assert.match(result.stdout,/FAIL 0/)
})

test('无 Node 运行环境不能把已完稿的文档提升至待评审', t => {
  const dir = temp(t)
  cpSync(join(root,'tests/fixtures/withdrawal'),dir,{recursive:true})
  const before = ['design.md','verification.md'].map(f=>readFileSync(join(dir,f),'utf8'))
  const res = spawnSync('node',[join(root,'scripts/design-check.mjs'),dir,'--final','--submit'],
    {cwd:dir,env:{PATH:join(dir,'missing-runtime')}})
  assert.equal(res.error?.code,'ENOENT')
  assert.deepEqual(['design.md','verification.md'].map(f=>readFileSync(join(dir,f),'utf8')),before)
  assert.match(before[0],/^status: 设计中$/m)
  assert.doesNotMatch(before[1],/^送审凭据 /m)
})

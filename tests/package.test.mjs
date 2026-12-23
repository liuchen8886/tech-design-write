import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, mkdtempSync, rmSync, cpSync, mkdirSync, symlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { checkLinks, parseMarkdown } from '../plugins/tech-design-skills/shared/scripts/markdown.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const plugin = join(root, 'plugins/tech-design-skills')
const shared = join(plugin, 'shared')
const entries = ['ask-architect', 'tech-design-review', 'tech-design-revise', 'tech-design-verify', 'tech-design-write']
const temp = t => {
  const dir = mkdtempSync(join(tmpdir(),'tech design 临时项目-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('市场清单指向单一插件，五个入口各有独立元数据，仅向导需要显式选择', () => {
  const read = path => readFileSync(path, 'utf8')
  const catalog = JSON.parse(read(join(root, '.agents/plugins/marketplace.json')))
  const manifest = JSON.parse(read(join(plugin, '.codex-plugin/plugin.json')))
  assert.equal(catalog.plugins.length, 1)
  assert.equal(catalog.plugins[0].name, manifest.name)
  assert.equal(resolve(root, catalog.plugins[0].source.path), plugin)
  const skills = resolve(plugin, manifest.skills)
  assert.deepEqual(readdirSync(skills,{withFileTypes:true}).filter(f=>f.isDirectory()).map(f=>f.name).sort(), entries)
  for (const name of entries) {
    const {meta} = parseMarkdown(read(join(skills, name, 'SKILL.md')))
    assert.equal(meta.name, name)
    assert.ok(meta.description)
    const ui = read(join(skills, name, 'agents/openai.yaml'))
    assert.match(ui, /^  display_name: ".+"$/m)
    assert.ok(ui.includes('$' + name))
    assert.equal(ui.match(/^  allow_implicit_invocation: (true|false)$/m)?.[1], String(name !== 'ask-architect'))
  }
})

function links(t) {
  const home = temp(t)
  const dir = join(home, '.agents/skills')
  mkdirSync(dir, {recursive:true})
  const run = (...flags) => spawnSync(process.execPath,[join(root,'scripts/link-skills.mjs'),...flags],{
    cwd: home, env: {...process.env, HOME:home, USERPROFILE:home}, encoding:'utf8'
  })
  return {dir, run}
}

test('全局链接从旧根目录升级，可重复执行，卸载仅解开本仓库链接', t => {
  const {dir, run} = links(t)
  symlinkSync(root,join(dir,'tech-design-write'),'dir')
  symlinkSync(plugin,join(dir,'unrelated'),'dir')
  for (const args of [[], [], ['--check']]) {
    const result=run(...args)
    assert.equal(result.status,0,result.stderr)
  }
  for (const name of entries) {
    assert.equal(realpathSync(join(dir,name)),realpathSync(join(plugin,'skills',name)))
  }
  const result=spawnSync(process.execPath,[join(dir,'tech-design-write/scripts/design-check.mjs'),
    join(root,'tests/fixtures/withdrawal'),'--final'],{cwd:dir,encoding:'utf8'})
  assert.equal(result.status,0,result.stdout+result.stderr)
  assert.equal(run('--unlink').status,0)
  assert.deepEqual(readdirSync(dir),['unrelated'])
})

for (const kind of ['文件','目录','其他链接']) {
  test('安装预检遇到同名'+kind+'时不覆盖，也不部分安装', t => {
    const {dir, run} = links(t)
    const name='tech-design-write', path=join(dir,name)
    if (kind==='文件') writeFileSync(path,'用户文件')
    if (kind==='目录') mkdirSync(path)
    if (kind==='其他链接') symlinkSync(join(dir,'missing'),path,'dir')
    assert.equal(run().status,1)
    assert.deepEqual(readdirSync(dir),[name])
    if (kind==='文件') assert.equal(readFileSync(path,'utf8'),'用户文件')
  })
}

test('仓库命令、可搬运插件和全局创作入口对两套旧文档计算相同的指纹', t => {
  const dir = temp(t)
  cpSync(plugin,dir,{recursive:true})
  for (const [name,expected] of [
    ['withdrawal','396c099566091ce86a1af04e809f3f648b9ae7e5de28aad42daf20bce5f5e579'],
    ['sorting','b428313b38b9841a338d6b4b48d5d5bf82b71d4d558e7f05f15e53cd949b1269']
  ]) {
    const fixture=join(root,'tests/fixtures',name)
    for (const path of [join(root,'scripts'),join(dir,'shared/scripts'),join(dir,'skills/tech-design-write/scripts')]) {
      const result=spawnSync(process.execPath,[join(path,'design-check.mjs'),fixture,'--fingerprint'],{cwd:dir,encoding:'utf8'})
      assert.equal(result.status,0,result.stdout+result.stderr)
      assert.equal(result.stdout.trim(),expected)
    }
  }
})

test('从入口可达全部指南与输出模板，引用可独立解析', () => {
  const seen = new Set()
  function walk(path) {
    if (seen.has(path)) return
    seen.add(path)
    const file = join(plugin,path)
    const md = parseMarkdown(readFileSync(file,'utf8'))
    // The context template is instantiated one directory below the main document.
    const output = path==='shared/assets/templates/context.md'
      ? join(dirname(file),'contexts/context.md') : file
    assert.deepEqual([...md.issues,...md.anchorCollisions,...checkLinks(output,md)],[],path)
    for (const {target} of md.links) {
      const link = target.split('#')[0]
      if (!link || link.includes(':') || !link.endsWith('.md')) continue
      const next = relative(plugin,resolve(dirname(output),link))
      assert.match(next, /^(skills|shared)\//)
      walk(next)
    }
  }
  for (const name of entries) walk('skills/' + name + '/SKILL.md')
  function checkDirectory(dir) {
    for (const entry of readdirSync(join(plugin,dir), {withFileTypes:true})) {
      const path = join(dir,entry.name)
      if (entry.isDirectory()) checkDirectory(path)
      else if (path.endsWith('.md')) assert.ok(seen.has(path),'无法从入口找到 '+path)
    }
  }
  checkDirectory('shared')
  checkDirectory('skills')
})

test('零安装运行时可以在其他目录复核单上下文待评审样例', t => {
  const dir = temp(t)
  cpSync(join(shared,'scripts'),join(dir,'tools'),{recursive:true})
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

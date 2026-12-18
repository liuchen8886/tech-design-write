#!/usr/bin/env node
// Install only the five named entries. Refuse to replace other tools or user directories.
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import {
  lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, symlinkSync, unlinkSync
} from 'node:fs'

const root = fileURLToPath(new URL('../', import.meta.url))
const plugin = join(root, 'plugins', 'tech-design-skills')
const home = join(homedir(), '.agents', 'skills')
const names = ['ask-architect', 'tech-design-review', 'tech-design-revise', 'tech-design-verify', 'tech-design-write']

function targetOf(path) {
  const stat = lstatSync(path, {throwIfNoEntry: false})
  if (!stat) return null
  if (!stat.isSymbolicLink()) throw Error('已有同名文件或目录，保留原样 ' + path)
  return resolve(dirname(path), readlinkSync(path))
}

function run(mode = '--install') {
  if (process.argv.length > 3 || !['--install','--check','--unlink'].includes(mode))
    throw Error('用法 node scripts/link-skills.mjs [--install | --check | --unlink]')

  const jobs = []
  for (const name of names) {
    const path = join(home, name)
    const target = join(plugin, 'skills', name)
    const current = targetOf(path)
    if (mode === '--unlink') {
      if (current === target) jobs.push({path, target, current})
      continue
    }
    for (const rel of ['SKILL.md','agents/openai.yaml']) readFileSync(join(target, rel))
    if (current === target) {
      console.log('OK', name, '→', target)
      continue
    }
    const legacy = name === 'tech-design-write' && current === resolve(root)
    if (current && !legacy) throw Error('同名链接来自其他位置，保留原样 ' + path)
    if (mode === '--check') throw Error('尚未指向本插件 ' + path)
    jobs.push({path, target, current})
  }
  if (mode !== '--unlink') {
    readFileSync(join(plugin, 'shared/scripts/design-check.mjs'))
    if (jobs.length) mkdirSync(home, {recursive:true})
  }
  // Preflight the entire set before writing. Switch the old Write link last.
  for (const {path, target, current} of jobs) {
    if (targetOf(path) !== current) throw Error('安装期间路径已变更 ' + path)
    if (mode === '--unlink') {
      unlinkSync(path)
      console.log('已解开', path)
      continue
    }
    if (current) {
      const temp = join(home, '.tech-design-write-' + randomUUID())
      symlinkSync(target, temp, 'dir')
      try { renameSync(temp, path) } catch (e) { unlinkSync(temp); throw e }
    } else {
      symlinkSync(target, path, 'dir')
    }
    console.log('已链接', path, '→', realpathSync(path))
  }
}

try { run(process.argv[2]) } catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

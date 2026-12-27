#!/usr/bin/env node
import { readFileSync, writeFileSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { inspect, withStatus } from './check-design.mjs'

const help = `用法  node scripts/design-check.mjs <设计目录> <检查方式>
  --stage 1..6       核验前序人工确认，检查本阶段，待确认时输出阶段指纹
  --context slug     检查指定上下文及其契约
  --impact           只读比较修订基线，列出变化和待核对范围
  --save-baseline    全量检查通过后在 progress.md 追加修订基线
  --fingerprint      输出设计及依据指纹，不执行送审
  --final            校验六次阶段确认、全套设计和当前内容复核依据
    --write-report   仅更新 verification.md 的自动化区域
    --submit         最终检查通过后写入送审凭据，并转为待评审
默认只读。退出码 0 通过，1 校验发现问题，2 参数、执行或写入错误。`

function replace(doc, content) {
  if (readFileSync(doc.path,'utf8') !== doc.text) throw Error(doc.name+' 已被其他编辑者修改，请重新检查')
  const tmp = doc.path+'.'+randomUUID()+'.tmp'
  writeFileSync(tmp,content,{flag:'wx',mode:statSync(doc.path).mode})
  try { renameSync(tmp,doc.path) } catch (e) { unlinkSync(tmp); throw e }
}

function run() {
  const {values:opt,positionals} = parseArgs({allowPositionals:true,options:{
    stage:{type:'string'}, context:{type:'string'}, final:{type:'boolean'},
    impact:{type:'boolean'}, 'save-baseline':{type:'boolean'},
    fingerprint:{type:'boolean'}, 'write-report':{type:'boolean'}, submit:{type:'boolean'},
    help:{type:'boolean',short:'h'}
  }})
  if (opt.help) { console.log(help); return 0 }
  if (positionals.length!==1 || [opt.stage,opt.context,opt.final,opt.fingerprint,opt.impact,opt['save-baseline']].filter(Boolean).length!==1 ||
      (opt.stage!==undefined && !/^[1-6]$/.test(opt.stage)) ||
      (opt.context!==undefined && !/^[a-z][a-z0-9-]*$/i.test(opt.context)) ||
      ((opt['write-report'] || opt.submit) && !opt.final)) throw Error(help)
  const root = resolve(positionals[0])
  const config = {stage:opt.context?5:Number(opt.stage||6), context:opt.context,
    impact:opt.impact, saveBaseline:opt['save-baseline'],
    final:Boolean(opt.final || opt['save-baseline']),fingerprintOnly:Boolean(opt.fingerprint)}
  const result = inspect(root,config)
  const {errors,warnings,report,main,block,fingerprint,status} = result
  if (opt.submit && !['设计中','评审修改中'].includes(status))
    errors.push('仅允许从设计中或评审修改中提交，请核对当前状态')
  if (opt.fingerprint && !errors.length) { console.log(fingerprint); return 0 }
  if (opt.impact) for (const line of result.change.lines) console.log('INFO '+line)
  const lines = [
    ...errors.map(s=>'FAIL '+s), ...warnings.map(s=>'WARN '+s),
    'INFO '+(result.summary || '校验输入')+'，FAIL '+errors.length+'，WARN '+warnings.length
  ]
  console.log(lines.join('\n'))
  if (opt.context && !errors.length)
    console.log('INFO 仅核对指定上下文及相关契约，仍需整阶段检查并核实适用的人工确认或沿用依据。')
  if (opt.stage && !errors.length && result.current==='待确认') {
    console.log('INFO 阶段 '+opt.stage+' 待人工确认，阶段指纹 '+result.stageDigest)
    console.log('INFO 请展示本阶段成果并等待人工确认。检查通过不授权继续或送审。')
  }
  if (opt.stage && !errors.length && result.current==='已完成')
    console.log('INFO 阶段 '+opt.stage+' 的人工确认记录与当前内容相符')
  if (opt.fingerprint) return 1
  if (config.saveBaseline && !errors.length) {
    const {key,line} = result.change.saved
    if (line) {
      const fresh = inspect(root,config)
      if (fresh.errors.length || fresh.change.saved.line!==line ||
          fresh.report.text!==report.text || fresh.main.text!==main.text)
        throw Error('保存基线前输入变化，请重试')
      const progress = result.progress
      const eol = progress.text.includes('\r\n') ? '\r\n' : '\n'
      replace(progress,progress.text+eol+line+eol)
    }
    console.log('INFO 修订基线 '+key+(line?' 已保存':' 已存在'))
  }
  if ((opt['write-report'] || opt.submit) && block && !errors.length) {
    // Re-read all inputs before committing. Write the receipt before changing status.
    const fresh = inspect(root,config)
    if (fresh.errors.length || fresh.fingerprint!==fingerprint || fresh.status!==status ||
        fresh.report.text!==report.text || fresh.progress.text!==result.progress.text)
      throw Error('校验过程中输入变化，请重试')
    const receipt = opt.submit ? fingerprint : result.receipt
    const body = ['最终自动校验通过 '+new Date().toISOString(), '设计指纹 '+fingerprint,
      ...lines, ...(receipt?['送审凭据 '+receipt]:[])].join('\n\n')
    const pending = withStatus(main.text,'待评审')
    if (opt.submit && pending===main.text) throw Error('无法确定要更新的状态字段')
    replace(report,block.replace(body))
    if (opt.submit) {
      replace(main,pending)
      console.log('INFO 当前设计已进入待评审，仍需人工技术评审')
    }
  }
  return errors.length?1:0
}

try { process.exitCode = run() } catch (err) {
  console.error('ERROR '+err.message)
  process.exitCode = 2
}

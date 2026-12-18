import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inspect } from '../plugins/tech-design-skills/shared/scripts/check-design.mjs'

// Simulate individual human replies in disposable fixtures. No production writer
// can generate a human decision or mark a stage complete on the user's behalf.
export function simulateConfirmations(dir, first, last = 6) {
  const file = join(dir,'progress.md')
  let log = readFileSync(file,'utf8')
  for (let stage=first; stage<=last; stage++) {
    const row = new RegExp('^\\| '+stage+' \\| [^|]+ \\|','m')
    log = log.replace(row, '| '+stage+' | 待确认 |')
    writeFileSync(file,log)
    const {errors,stageDigest,current} = inspect(dir, {stage,final:false})
    assert.deepEqual(errors,[])
    assert.equal(current,'待确认')
    const confirmation = '| '+stage+' | '+stageDigest+' | 确认 | 模拟用户逐阶段回复，第 '+stage+' 阶段同意 |'
    log = log.replace(/^\| 确认阶段 \|.*(?:\n\|.*)+/m,'$&\n'+confirmation)
      .replace(row,'| '+stage+' | 已完成 |')
    writeFileSync(file,log)
    assert.deepEqual(inspect(dir,{stage,final:false}).errors,[])
  }
}

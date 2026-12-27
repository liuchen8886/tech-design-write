import { describeImpact, differences, encodeBaseline, hash, loadBaselines, rows, snapshot } from './impact.mjs'

const checks = Array.from({length:12},(_,i) => 'V'+String(i+1).padStart(2,'0'))
const stages = ['1','2','3','4','5','6']
const meaningful = text => text && !/^(无|沿用|通过|待定|未执行|待填写|待补充|TODO|TBD|[-—]+)$/i.test(text)
const columns = {
  plan:'修订基线 级别 重新确认阶段 计划复验 变更与影响',
  reuse:'依赖基线 沿用阶段 依赖指纹 核对依据',
  results:'复验基线 本次指纹 执行方式 验证项 范围与证据'
}

function selection(value, valid, fail) {
  if (value==='全部') return valid
  if (value==='无') return []
  const entries = value.split(/[,，]/).map(v => v.trim())
  if (entries.some(v => !valid.includes(v)) || new Set(entries).size!==entries.length)
    fail('修订范围含未知或重复编号 '+value)
  return entries
}

// Use the original V rows as evidence. Each revision records only the new work
// and a reason for carrying forward the other, unchanged rows.
function verifyResults(base,now,plan,results,fail) {
  if (plan.level==='L0' && now.version!==base.version) fail('L0 等价修订应保留业务版本')
  if (plan.level!=='L0' && now.version===base.version) fail('实质修订需更新业务版本')
  const done = new Set()
  for (const [,target,mode,scope,note] of results) {
    if (target!==now.fingerprint || !meaningful(note)) fail('复验记录缺少当前指纹或实际证据')
    if (!['重新验证','局部复验','沿用证据','不适用'].includes(mode)) fail('复验执行方式无效 '+mode)
    const list = scope==='其余' && mode==='沿用证据'
      ? checks.filter(v => !done.has(v)) : selection(scope,checks,fail)
    if (!list.length) fail('复验记录缺少验证项')
    for (const v of list) {
      if (done.has(v)) fail(v+' 重复安排复验')
      done.add(v)
      if (mode==='沿用证据' && (plan.verify.includes(v) || !base.evidence[v] ||
          base.evidence[v]!==now.evidence[v])) fail(v+' 已列入复验计划或原证据变化，不能沿用')
      if (mode==='不适用' && now.verdicts[v]!=='不适用') fail(v+' 裁剪与内容校验结论不符')
    }
  }
  const missing = checks.filter(v => !done.has(v))
  if (missing.length) fail('增量复验缺少执行结果或沿用依据 '+missing.join('、'))
}

function readPlan(entries,fail) {
  if (!entries.length) return
  if (entries.length>1) fail('同一修订基线只能有一份当前计划')
  const [,level,scope,items,note] = entries[0]
  const renew = selection(scope,stages,fail)
  const verify = selection(items,checks,fail)
  if (renew.join()!==[...renew].sort().join()) fail('重新确认阶段须按升序登记')
  if (!/^L[0-4]$/.test(level) || !meaningful(note)) fail('修订计划需要 L0～L4 和实际影响依据')
  if (level==='L0' && renew.length) fail('L0 只适用于语义等价变更')
  if (level!=='L0' && (!renew.length || !verify.length)) fail('实质修订需指定重新确认阶段及计划复验项')
  return {level,renew,verify,note}
}

// A baseline is produced only after a successful final check. Bind each checkpoint
// to its original human records and all prior plans, dependency checks and results.
export function revision(input) {
  const {progress,report,confirmations,latest,fail,impact,saveBaseline,stage,final,waiting} = input
  const history = loadBaselines(progress,fail)
  const [key,base] = [...history].at(-1) ?? []
  const records = Object.entries(columns).map(([kind,names]) => {
    const entries = rows(kind==='results'?report:progress,names)
    for (const [id] of entries) if (!history.has(id)) fail('未知修订基线 '+id)
    return entries
  })
  if (!base && !impact && !saveBaseline) return
  const current = records.map(entries => entries.filter(row => row[0]===key))
  const [plans,reuse,results] = current
  if (reuse.some(([,scope,digest,note]) => !/^[1-6](,[1-6])*$/.test(scope) ||
      !/^[a-f0-9]{64}$/.test(digest) || !meaningful(note))) fail('沿用记录必须有阶段、依赖指纹和实际核对依据')
  const archived = records.map(entries => entries.filter(row => row[0]!==key))
  const now = snapshot(input)
  const lines = ['设计指纹 '+now.fingerprint]
  if (base) {
    lines.push('修订基线 '+key)
    if (base.id!==now.id || base.history!==hash([confirmations.slice(0,base.count),archived]))
      fail('修订基线与原人工确认或历史复验记录不符')
  }
  const plan = readPlan(plans,fail)
  const deliveryDigest = plan && hash([now.bindings[5],key,plan,results])
  const result = {lines,carried:new Set(),key,plan}
  if (impact) lines.push(...describeImpact(base,now))
  function describePending() {
    const stale = stages.filter(n => {
      if (result.carried.has(+n)) return false
      const record = latest.get(+n)
      if (record?.verdict!=='确认') return true
      if (base && record.index<base.count)
        return plan?.renew.includes(n) || base.bindings[n-1]!==now.bindings[n-1]
      return record.digest!==(n==='6' && plan ? deliveryDigest : now.bindings[n-1])
    })
    if (stale.length) lines.push('原记录需复查 '+stale.join('、'))
  }
  if (!plan && (reuse.length || results.length)) fail('沿用或复验记录缺少对应修订计划')
  if (saveBaseline) {
    const audit = hash([confirmations,records])
    if (base && base.history===audit && base.fingerprint===now.fingerprint &&
        base.bindings.every((value,i) => value===now.bindings[i])) result.saved = {key}
    else result.saved = encodeBaseline({...now,count:confirmations.length,history:audit,parent:key})
  }
  if (!base) {
    if (impact) describePending()
    return result
  }

  // Earlier snapshots can already include carried stages. Only exact matches
  // remain valid without a new, explicitly justified dependency check.
  const pending = []
  const flush = () => {
    if (!pending.length) return
    const group = pending.splice(0)
    const end = Number(group.at(-1))
    const prior = confirmations.slice(base.count).filter(([n]) => Number(n)<end)
    const token = hash([key,plan,group,now.bindings.slice(0,end),prior,end===6?results:[]])
    const row = reuse.filter(([,scope]) => scope===group.join(',')).at(-1)
    if (row && row[2]===token && meaningful(row[3])) {
      for (const n of group) result.carried.add(+n)
      lines.push('已记录依赖核对 '+group.join(','))
    } else if (end===6 && !results.length) {
      lines.push('先登记增量复验结果，再获取阶段 '+group.join(',')+' 的依赖指纹')
    } else {
      lines.push('待核对沿用阶段 '+group.join(',')+' 依赖指纹 '+token)
    }
  }
  let upstream = false
  for (const n of stages) {
    const i = Number(n)
    const record = latest.get(i)
    const fresh = record?.index>=base.count
    const direct = base.stages[i-1]!==now.stages[i-1]
    const changed = base.bindings[i-1]!==now.bindings[i-1]
    if (plan?.renew.includes(n)) {
      flush()
      upstream = true
      if (!fresh && !impact && (input.requireAll || i<stage || (i===stage && input.current==='已完成' && !input.focus)))
        fail('阶段 '+n+' 需要本轮人工确认')
      continue
    }
    if (fresh) {
      flush()
      upstream = true
      if (plan) fail('阶段 '+n+' 出现计划外确认，请重新评估')
      continue
    }
    if (!upstream && !changed) {
      result.carried.add(i)
    } else if (plan && (plan.level==='L0' || !direct)) {
      pending.push(n)
    } else if (plan && direct) {
      lines.push('超出计划，阶段 '+n+' 自身内容变化')
      if (!impact && (final || i<=stage)) fail('阶段 '+n+' 自身内容变化，请扩大重新确认范围')
    }
    upstream ||= changed
  }
  flush()
  if (impact) describePending()
  if (plan) {
    if (plan.level==='L0' && (differences(base.evidence,now.evidence).length ||
        hash([...base.relations].sort())!==hash([...now.relations].sort()))) fail('L0 不可改变追溯关系或验证结论与证据')
    if (final || (stage===6 && (waiting || input.current==='已完成') && !impact))
      verifyResults(base,now,plan,results,fail)
    if (impact) {
      lines.push('计划 '+plan.level+'，重新确认 '+(plan.renew.join(',')||'无')+'，复验 '+(plan.verify.join(',')||'无'))
      verifyResults(base,now,plan,results,message => lines.push('待处理 '+message))
    }
    result.deliveryDigest = deliveryDigest
  }
  return result
}

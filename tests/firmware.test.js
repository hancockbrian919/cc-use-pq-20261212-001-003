import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {experience} from '../desk/service.js';

function fixture(t,path=':memory:') {
  let time=0;
  const model=experience(path,()=>new Date(Date.UTC(2026,11,12,6,0,time++)));
  if (t) t.after(()=>model.close());
  return model;
}
function refused(code,fn) {
  assert.throws(fn,error=>{assert.equal(error.code,code);return true;});
}
function operator(model,room) {
  let n=0;
  const run=(kind,fields={})=>model.dispatch(room,kind,room+'-fw-'+(++n),
    {revision:model.work(room).revision,...fields});
  return {
    choose:(device,scenario='captions')=>run('choose',{device,scenario}),
    plan:(device,firmware)=>run('plan',{device,firmware}),
    renew:()=>run('renew'),
    switch:()=>run('switch'),
    window:(from,through)=>run('window',{from,through}),
    sign:()=>run('sign'),
    cancel:()=>run('cancel'),
  };
}

test('firmware roadmap lists the staged versions with charge and tuning differences',t=>{
  const model=fixture(t);
  const view=model.firmwareCandidates('iris-east');
  assert.deepEqual(view.candidates.map(row=>row.firmware),['2.0','2.1','3.0']);
  const next=view.candidates.find(row=>row.firmware==='3.0');
  assert.equal(next.extraCharge,8);
  assert.deepEqual(next.tuning,{lag:-60,quality:6});
  assert.equal(view.candidates.find(row=>row.firmware==='2.1').current,true);
  assert.equal(view.plan,null);
  refused('firmware',()=>model.firmwareCandidates('sparrow'));
});

test('idle unit applies a planned firmware immediately and keeps the same product name',t=>{
  const model=fixture(t);
  const north=operator(model,'north');
  const result=north.plan('iris-east','3.0');
  assert.equal(result.status,'scheduled');
  assert.equal(result.firmware,'3.0');
  const unit=model.effectiveUnit('iris-east');
  assert.equal(unit.firmware,'3.0');
  assert.equal(unit.baseFirmware,'2.1');
  assert.equal(unit.title,'虹膜眼镜 · 东侧样机');
  assert.equal(unit.extraCharge,8);
  // 新版耗电要求改变了候选结果：iris-west 电量 30% 无法满足 43% 的字幕任务
  const choices=model.devices('north','captions');
  const east=choices.find(row=>row.id==='iris-east');
  assert.equal(east.firmware,'3.0');
  assert.equal(east.requiredCharge,43);
  assert.equal(east.ready,true);
  const west=choices.find(row=>row.id==='iris-west');
  assert.deepEqual(west.reasons,['电量不足以完成体验']);
});

test('planning on a held unit stays pending until the attendant chooses renew or switch',t=>{
  const model=fixture(t);
  const south=operator(model,'south');
  south.choose('iris-east');
  assert.equal(model.work('south').firmware,'2.1');
  const planned=south.plan('iris-east','3.0');
  assert.equal(planned.status,'planned');
  // 试用仍锁定旧版固件与旧证据
  assert.equal(model.work('south').firmware,'2.1');
  assert.equal(model.work('south').plan,'3.0');
  assert.equal(model.effectiveUnit('iris-east').firmware,'2.1');
  assert.equal(model.effectiveUnit('iris-east').plan,'3.0');
  // 续办旧版：撤回计划，能力承诺不变
  const renewed=south.renew();
  assert.equal(renewed.status,'renewed');
  assert.equal(model.work('south').firmware,'2.1');
  assert.equal(model.work('south').plan,null);
  assert.equal(model.effectiveUnit('iris-east').plan,null);
  refused('plan',()=>south.renew());
});

test('switching firmware resets the window and changes the evidence under an explicit notice',t=>{
  const model=fixture(t);
  const south=operator(model,'south');
  south.choose('iris-east');
  south.window(1,19);
  south.plan('iris-east','3.0');
  const oldEvidence=model.sample('south',{from:0,through:24}).included;
  const switched=south.switch();
  assert.equal(switched.status,'switched');
  assert.equal(switched.firmware,'3.0');
  const work=model.work('south');
  assert.equal(work.firmware,'3.0');
  assert.equal(work.plan,null);
  assert.deepEqual(work.window,{from:0,through:24});
  assert.match(work.notice,/3\.0/);
  const newEvidence=model.sample('south',{from:0,through:24}).included;
  assert.notDeepEqual(newEvidence,oldEvidence);
  // 3.0 调优：字幕响应更快、信号更稳
  assert.equal(newEvidence[0].response,oldEvidence[0].response-60);
  assert.equal(newEvidence[0].quality,oldEvidence[0].quality+6);
  // 进行中的试用只保留新版证据，不与旧版混用
  assert.equal(model.timeline('south').filter(row=>row.kind==='switch').length,1);
});

test('signed record freezes firmware, actual capabilities and the sampling basis',t=>{
  const model=fixture(t);
  const south=operator(model,'south');
  south.choose('iris-east');
  south.plan('iris-east','3.0');
  south.switch();
  const signed=south.sign();
  const record=model.signed(signed.record);
  assert.equal(record.firmware,'3.0');
  assert.deepEqual(record.capabilities.skills,['captions','offline','direction']);
  assert.deepEqual(record.basis.window,{from:0,through:24});
  assert.equal(record.basis.requiredCharge,43);
  assert.equal(record.basis.extraCharge,8);
  // 释放后样机保持新版
  assert.equal(model.effectiveUnit('iris-east').firmware,'3.0');
  // 下载文本保留当时固件、能力和采样依据
  const text=model.printable(record.code);
  assert.match(text,/固件 3\.0/);
  assert.match(text,/实际能力 captions、offline、direction/);
  assert.match(text,/采样依据 同一任务 captions/);
  assert.match(text,/耗电要求 任务基准 35% \+ 固件附加 8% = 43%/);
});

test('releasing without a decision applies the pending plan automatically',t=>{
  const model=fixture(t);
  const south=operator(model,'south');
  south.choose('iris-east');
  south.plan('iris-east','3.0');
  south.cancel();
  assert.equal(model.effectiveUnit('iris-east').firmware,'3.0');
  assert.equal(model.effectiveUnit('iris-east').plan,null);
  assert.equal(model.effectiveUnit('iris-east').holder,null);
  // 签发释放同样自动生效
  const north=operator(model,'north');
  north.plan('iris-east','2.1');
  north.choose('iris-east');
  north.plan('iris-east','3.0');
  north.sign();
  assert.equal(model.effectiveUnit('iris-east').firmware,'3.0');
});

test('cross-version comparison stays on the same task basis and marks every shared event',t=>{
  const model=fixture(t);
  const north=operator(model,'north');
  const south=operator(model,'south');
  north.plan('iris-east','2.1');
  north.choose('iris-east');
  const old=north.sign();
  south.plan('iris-east','3.0');
  south.choose('iris-east');
  const next=south.sign();
  const result=model.comparison(old.record,next.record);
  assert.equal(result.comparable,true);
  assert.equal(result.crossVersion,true);
  assert.equal(result.sameBasis,true);
  assert.match(result.basis,/同一任务 captions/);
  assert.equal(result.rows.length,6);
  assert.ok(result.rows.every(row=>row.sameBasis));
  assert.equal(result.rows[0].basis,'2 秒同一任务事件');
  // 新版字幕调优（lag -60、quality +6）体现在同一事件的响应差与中位数上
  assert.equal(result.rows[0].lagDifference,-60);
  assert.ok(result.latency.right<result.latency.left);
  assert.notDeepEqual(result.rates,{left:result.rates.right,right:result.rates.right});
});

test('printed download preserves the frozen firmware, capabilities and basis after later upgrades',t=>{
  const model=fixture(t);
  const north=operator(model,'north');
  north.plan('iris-east','2.1');
  north.choose('iris-east');
  const old=north.sign();
  // 之后样机升到 3.0，旧记录文本仍冻结在 2.1
  north.plan('iris-east','3.0');
  const text=model.printable(old.record);
  assert.match(text,/固件 2\.1（虹膜稳定字幕固件）/);
  assert.match(text,/实际能力 captions、offline、direction/);
  assert.match(text,/耗电要求 任务基准 35% \+ 固件附加 0% = 35%/);
  assert.match(text,/签发门槛 最少样本 4 · 信号 ≥ 75 · 响应 ≤ 850 ms/);
  const oldRecord=model.signed(old.record);
  assert.equal(oldRecord.basis.extraCharge,0);
  assert.equal(model.effectiveUnit('iris-east').firmware,'3.0');
});

test('idle planning does not advance the trial revision while held planning does',t=>{
  const model=fixture(t);
  const north=operator(model,'north');
  assert.equal(model.work('north').revision,0);
  north.plan('iris-east','3.0');
  assert.equal(model.work('north').revision,0);
  north.plan('iris-east','2.1');
  assert.equal(model.work('north').revision,0);
  north.choose('iris-east');
  assert.equal(model.work('north').revision,1);
  north.plan('iris-east','3.0');
  assert.equal(model.work('north').revision,2);
});

test('another station cannot plan firmware for a unit in transit, and bad versions are rejected',t=>{
  const model=fixture(t);
  const south=operator(model,'south');
  south.choose('iris-east');
  const north=operator(model,'north');
  refused('held',()=>north.plan('iris-east','3.0'));
  refused('firmware',()=>north.plan('loop','3.0'));
  refused('firmware',()=>south.plan('iris-east','9.9'));
  refused('idle',()=>north.switch());
  refused('idle',()=>north.renew());
  // 未挂计划不能转版
  const spare=operator(model,'north');
  spare.choose('sparrow');
  refused('plan',()=>spare.switch());
});

test('switching is refused when the new firmware charge requirement cannot be met',t=>{
  const model=fixture(t);
  const north=operator(model,'north');
  // iris-west 电量 30%，2.0 下字幕任务需要 35%，本不可领；先在柜回退确认其 3.0 需电 43%
  north.plan('iris-west','2.0');
  north.choose('iris-west','navigation');
  assert.equal(model.work('north').firmware,'2.0');
  north.plan('iris-west','3.0');
  // navigation 基准 27% + 附加 8% = 35%，仍高于 30% 电量
  refused('compatibility',()=>north.switch());
  // 拒绝转版不改变在用固件与计划，试用证据保持旧版
  assert.equal(model.work('north').firmware,'2.0');
  assert.equal(model.work('north').plan,'3.0');
});

test('firmware decisions survive reopening the native SQLite database',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'bench-firmware-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'firmware.sqlite');
  const first=experience(path);
  const held=first.dispatch('south','choose','persist-hold',
    {device:'iris-east',scenario:'captions',revision:0});
  first.dispatch('south','plan','persist-plan',
    {device:'iris-east',firmware:'3.0',revision:held.revision});
  first.close();

  const second=experience(path);
  try {
    assert.equal(second.effectiveUnit('iris-east').firmware,'2.1');
    assert.equal(second.effectiveUnit('iris-east').plan,'3.0');
    assert.deepEqual(second.work('south').plan,'3.0');
    const switched=second.dispatch('south','switch','persist-switch',
      {revision:second.work('south').revision});
    assert.equal(switched.firmware,'3.0');
  } finally {second.close();}

  const last=fixture(t,path);
  assert.equal(last.effectiveUnit('iris-east').firmware,'3.0');
  assert.equal(last.work('south').firmware,'3.0');
});

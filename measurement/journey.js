import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function walk(page, model, lab, origin) {
  const find=selector=>page.locator(selector);
  const wait=selector=>find(selector).waitFor({state:'visible'});
  const click=selector=>find(selector).click();
  const settle=()=>page.getByText('办理成功。').waitFor({state:'visible'});
  const phase=(name)=>lab.boundary(name);
  const desk=id=>click('[data-open="'+id+'"]');
  async function revision(id,current) {
    await wait('[data-room="'+id+'"][data-revision="'+current+'"]');
    assert.equal(model.work(id).revision,current);
  }
  async function preview(ok) {
    await click('[data-sample]');
    await wait('[data-evidence="'+ok+'"]');
  }

  await page.goto(origin);
  await wait('[data-open="north"]');
  await page.waitForLoadState('networkidle');
  const initial=await lab.metrics();
  phase('open');
  await desk('north');
  await wait('[data-fit="iris-east"]');
  assert.equal(await find('[data-device="iris-west"]').isDisabled(),true);
  assert.equal(await find('[data-device="cobble"]').isDisabled(),true);

  phase('claim');
  const endpoint=origin+'/api/room/north/choose';
  let calls=0;
  await page.route(endpoint,async route=>{
    if(calls++) return route.continue();
    const original=await route.fetch();
    assert.equal(original.status(),201);
    await route.abort('failed');
  });
  await click('[data-device="iris-east"]');
  await page.getByText('办理回执暂未收到。').waitFor();
  assert.equal(model.work('north').revision,1);
  await page.getByRole('button',{name:'重新确认'}).click();
  await wait('[data-trial]');
  await page.getByText('已取回原回执。').waitFor();
  await page.unroute(endpoint);
  assert.equal(model.timeline('north').length,1);

  phase('contention');
  await desk('south');
  await wait('[data-fit="iris-east"]');
  assert.ok((await find('[data-fit="iris-east"]').textContent()).includes('另一体验位'));
  assert.equal(await find('[data-device="iris-east"]').isDisabled(),true);
  await desk('north');
  await wait('[data-trial]');

  phase('sample');
  await find('[name="through"]').fill('5');
  await preview(false);
  assert.equal(await find('[data-sign]').isDisabled(),true);
  assert.equal(model.work('north').revision,1);
  await click('[data-window]');
  await revision('north',2);
  await preview(false);
  await find('[name="through"]').fill('24');
  await click('[data-window]');
  await revision('north',3);
  await preview(true);
  assert.equal(await find('[data-sign]').isEnabled(),true);
  phase('signature');
  await click('[data-sign]');
  await wait('[data-record="north-4"]');
  assert.equal(model.work('north').state,'idle');
  assert.equal(model.signed('north-4').summary.counts.valid,4);
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('下载体验记录').click()]);
  const slip=await readFile(await download.path(),'utf8');
  assert.ok(slip.includes('序列号 I-201'));

  phase('repeat');
  await desk('south');
  await wait('[data-fit="iris-east"]');
  assert.equal(await find('[data-device="iris-east"]').isEnabled(),true);
  await click('[data-device="sparrow"]');
  await revision('south',1);
  await preview(true);
  await click('[data-sign]');
  await wait('[data-record="south-2"]');
  phase('comparison');
  await click('[data-compare]');
  await wait('[data-outcome="left"]');
  const comparison=model.comparison('north-4','south-2');
  assert.equal(comparison.common,6);
  assert.equal(comparison.numberOfSharedSuccesses,3);
  assert.deepEqual(comparison.rates,{left:66.7,right:50});

  phase('timeline');
  await desk('north');
  await page.getByRole('button',{name:'办理流水'}).click();
  await wait('[data-timeline="north"]');
  assert.deepEqual(model.timeline('north').map(row=>row.kind),['choose','window','window','sign']);

  phase('inventory');
  await click('#inventory');
  await wait('[data-unit-detail="iris-east"]');
  await click('[data-filter="held"]');
  await page.getByText('这个状态没有样机。').waitFor();
  await click('[data-filter="ready"]');
  await wait('[data-unit-detail="iris-east"]');
  phase('inspection');
  await click('[data-unit-detail="iris-east"]');
  await wait('[data-unit="iris-east"]');
  assert.deepEqual(model.inspect('iris-east').counters,{supported:4,total:6,available:4});

  // 整页重载的入口资源归入 reload，不计入“打开到内容完整”的额外请求预算。
  phase('reload');
  await page.goto(origin);
  await wait('[data-open="north"]');
  await desk('north');
  await wait('[data-fit="iris-west"]');
  phase('candidates');
  await click('[data-firmware-button="iris-west"]');
  await wait('[data-firmware="iris-west"]');
  assert.deepEqual(model.firmwareCandidates('iris-west').candidates.map(row=>row.firmware),['2.0','2.1','3.0']);
  // 先查看候选，再调整空闲样机固件计划：在柜样机立即生效
  await find('[data-firmware-select="iris-west"]').selectOption('3.0');
  await click('[data-plan="iris-west"]');
  await page.getByText('办理成功。').waitFor();
  assert.equal(model.effectiveUnit('iris-west').firmware,'3.0');

  phase('held-claim');
  await desk('north');
  await wait('[data-fit="iris-east"]');
  const beforeChoose=model.work('north').revision;
  await click('[data-device="iris-east"]');
  await revision('north',beforeChoose+1);
  await wait('[data-trial]');
  phase('held-panel');
  await click('[data-held-firmware="iris-east"]');
  await wait('[data-firmware="iris-east"]');
  await find('[data-firmware-select="iris-east"]').selectOption('3.0');
  phase('held-plan');
  await click('[data-plan="iris-east"]');
  await settle();
  await wait('[data-pending-plan="3.0"]');
  assert.equal(model.work('north').firmware,'2.1');
  assert.equal(model.work('north').plan,'3.0');

  phase('renew-plan');
  await settle();
  await click('[data-renew]');
  await settle();
  await wait('[data-trial]');
  assert.equal(model.work('north').plan,null);
  phase('replan');
  await page.locator('[data-held-firmware="iris-east"]').click();
  await wait('[data-firmware="iris-east"]');
  await find('[data-firmware-select="iris-east"]').selectOption('3.0');
  await click('[data-plan="iris-east"]');
  await settle();
  await wait('[data-pending-plan="3.0"]');
  const beforeSwitch=model.sample('north',{from:0,through:24}).included;
  phase('switch-firmware');
  await click('[data-switch]');
  await settle();
  await wait('[data-firmware-notice]');
  assert.equal(model.work('north').firmware,'3.0');
  assert.deepEqual(model.work('north').window,{from:0,through:24});
  const afterSwitch=model.sample('north',{from:0,through:24}).included;
  assert.notDeepEqual(afterSwitch,beforeSwitch);
  phase('sign-new');
  await preview(true);
  await page.locator('[data-sign]').click();
  await settle();
  await wait('[data-archive]');
  const newCode=model.work('north').lastCode;
  await wait('[data-record="'+newCode+'"]');
  assert.equal(model.signed(newCode).firmware,'3.0');
  const oldCode='north-4';

  // 整页重载归入 reload；档案列表加载完成后，详情阶段只统计选定记录的额外请求。
  phase('reload');
  await page.goto(origin);
  await wait('[data-open="north"]');
  await click('#archive');
  await wait('[data-archive]');
  phase('archive-detail');
  const detailRequests=()=>lab.rows().filter(row=>row.phase==='archive-detail'&&
    row.path.startsWith('/api/record/')&&!row.path.endsWith('.txt')).length;
  assert.equal(detailRequests(),0);
  await click('[data-detail="'+oldCode+'"]');
  await wait('[data-record="'+oldCode+'"]');
  await wait('[data-record-firmware="2.1"]');
  assert.equal(detailRequests(),1);
  await click('[data-detail="'+newCode+'"]');
  await wait('[data-record-firmware="3.0"]');
  await wait('[data-record-basis]');
  assert.equal(detailRequests(),2);
  const oldRecord=model.signed(oldCode);
  const newRecord=model.signed(newCode);
  assert.equal(oldRecord.firmware,'2.1');
  assert.equal(newRecord.firmware,'3.0');
  assert.ok(newRecord.capabilities.skills.includes('captions'));
  assert.equal(newRecord.basis.requiredCharge,43);

  phase('cross-comparison');
  const compareSelects=find('select[name="left"], select[name="right"]');
  await compareSelects.first().selectOption(oldCode);
  await compareSelects.nth(1).selectOption(newCode);
  await click('[data-compare]');
  await wait('[data-cross-version="true"]');
  await wait('[data-basis]');
  const cross=model.comparison(oldCode,newCode);
  assert.equal(cross.crossVersion,true);
  assert.equal(cross.sameBasis,true);
  assert.ok(cross.rows.every(row=>row.sameBasis));
  const recordDetailRows=lab.rows().filter(row=>row.phase==='archive-detail'&&
    row.path.startsWith('/api/record/')&&!row.path.endsWith('.txt'));
  assert.equal(recordDetailRows.length,2);

  await page.waitForLoadState('networkidle');
  const end=await lab.metrics();
  return {
    initial,end,requests:lab.rows(),result:{
      records:model.records().map(row=>model.signed(row.code)),
      timeline:model.timeline('north'),rooms:model.rooms(),comparison,cross,slip,
      firmware:{west:model.effectiveUnit('iris-west').firmware,east:model.effectiveUnit('iris-east').firmware},
    },
  };
}

import {get} from './api.js';
import {action,box,button,heading,item,list,node,p} from './dom.js';

export async function firmwarePanel(host,unitId,roomId,revision,events) {
  const data=await get('unit/'+unitId+'/firmware',{signal:events.signal});
  if (events.signal.aborted) return;
  const field=node('select',{name:'firmware','data-firmware-select':unitId},
    ...data.candidates.map(candidate=>node('option',
      {value:candidate.firmware,selected:candidate.current},
      candidate.firmware+' · '+candidate.title)));
  const submit=async()=>{
    // 提交前读取最新试用版次，避免面板停留期间版次已变化导致误报过期。
    const latest=await get('room/'+roomId,{signal:events.signal});
    if(events.signal.aborted) return;
    events.dispatch(roomId,'plan',
      {device:unitId,firmware:field.value,revision:latest.revision});
  };
  host.replaceChildren(
    box(
      heading(3,'固件升级计划 · '+data.title,{'data-firmware':unitId}),
      p('当前固件 '+data.firmware+(data.plan?' · 待生效计划 '+data.plan:' · 暂无待生效计划'),
        {'data-firmware-state':unitId}),
      data.holder
        ? p('样机当前在 '+data.holder.name+' 试用：持有期间安排的计划会挂起，由值班员续办旧版或转到新版。',{class:'hint'})
        : p('样机当前在柜：安排的固件计划立即生效。',{class:'hint'}),
      node('label',{},'选择批次固件',field),
      list(data.candidates.map(candidate=>item(
        heading(4,candidate.firmware+' · '+candidate.title),
        p('附加耗电 +'+candidate.extraCharge+' 个百分点'+
          (candidate.current?' · 当前版本':'')+
          (candidate.firmware===data.plan?' · 已排计划':'')),
        p(candidate.notice,{class:'hint'}),
      ))),
      action(button('安排固件计划',()=>void submit(),{'data-plan':unitId})),
    ),
  );
}

export function planBanner(work,events) {
  if (!work.plan) return null;
  const renew=button('续办旧版',
    ()=>events.dispatch(work.id,'renew',{revision:work.revision}),
    {class:'secondary','data-renew':true});
  const switchButton=button('转到新版',
    ()=>events.dispatch(work.id,'switch',{revision:work.revision}),
    {'data-switch':true});
  return box(
    heading(4,'待生效固件计划 '+work.plan,{'data-pending-plan':work.plan}),
    p('当前试用仍按固件 '+work.firmware+' 取证。请明确选择：续办旧版则撤回计划、能力承诺不变；转到新版将重置采样区间并按新版能力重新取证。',
      {class:'hint'}),
    action(renew,switchButton),
  );
}

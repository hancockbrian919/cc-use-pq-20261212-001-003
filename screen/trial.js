import {get} from './api.js';
import {action,button,heading,interval,p} from './dom.js';

export async function trial(host,work,events) {
  const detail=document.createElement('div');
  detail.setAttribute('aria-live','polite');
  const session=work.scenarios.find(row=>row.id===work.scenario);
  let local;
  const form=interval(work.window,undefined,()=>{
    local?.abort();
    detail.replaceChildren();
    sign.disabled=true;
  });
  const send=(kind,data={})=>events.dispatch(work.id,kind,{revision:work.revision,...data});
  const sign=button('签发体验记录',()=>send('sign'),{'data-sign':true});
  sign.disabled=true;
  async function inspect() {
    if(!form.valid()) return;
    local?.abort();
    local=new AbortController();
    const signal=AbortSignal.any([events.signal,local.signal]);
    detail.textContent='正在读取采样…';
    try {
      const {showSample}=await import('./samples.js');
      if(signal.aborted) return;
      const query=new URLSearchParams(form.input());
      const data=await get('room/'+work.id+'/sample?'+query,{signal});
      if(signal.aborted) return;
      showSample(detail,data);
      const {from,through}=data.window;
      sign.disabled=!data.sufficient||work.revision!==data.revision||
        from!==work.window.from||through!==work.window.through;
    } catch(error) {
      if(!signal.aborted) detail.textContent=error.message;
    }
  }
  const {planBanner}=await import('./firmware.js');
  if(events.signal.aborted) return;
  const banner=planBanner(work,events);
  const openPlan=button('固件计划',async()=>{
    const {firmwarePanel}=await import('./firmware.js');
    const panel=document.createElement('div');
    // 面板使用独立信号：主界面每次办理都会重渲染并中止旧信号，
    // 这里不与 events.signal 组合，避免续办/转版后面板读取被误中止。
    const local=new AbortController();
    host.append(panel);
    await firmwarePanel(panel,work.device,work.id,work.revision,{...events,signal:local.signal});
  },{class:'secondary','data-held-firmware':work.device});
  host.replaceChildren(
    heading(3,session.title,{'data-trial':true}),
    p('样机 '+work.device+' · 固件 '+work.firmware+' · 参考体验 '+session.minutes+' 分钟',
      {'data-trial-firmware':work.firmware}),
    work.notice?p('固件变更提示：'+work.notice,{class:'problem','data-firmware-notice':true}):null,
    ...(banner?[banner]:[]),
    form.block,
    action(button('查看采样',inspect,{'data-sample':true}),
      button('保存区间',()=>{if(form.valid())void send('window',form.input());},{class:'secondary','data-window':true}),
      button('归还样机',()=>send('cancel'),{class:'secondary','data-cancel':true}),
      openPlan),
    detail,action(sign));
}

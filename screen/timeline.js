import {get} from './api.js';
import {action,box,button,heading,item,list,p} from './dom.js';
const labels={choose:'领取样机',window:'调整采样区间',cancel:'归还样机',sign:'签发体验记录',
  plan:'安排固件计划',renew:'续办旧版固件',switch:'转到新版固件'};
const statusText={scheduled:'空闲样机，计划立即生效',planned:'持有中，计划挂起',
  renewed:'已续办旧版，撤回升级计划',switched:'已转到新版，采样重新开始'};

export async function timeline(host,id,signal,back) {
  const data=await get('room/'+id+'/timeline',{signal});
  if(signal.aborted) return;
  const rows=data.map(row=>{
    const details=[row.old,row.device,row.record].filter(Boolean);
    if(row.kind==='plan'||row.kind==='renew'||row.kind==='switch') {
      details.push('固件 '+(row.firmware??row.toFirmware));
      if(row.status) details.push(statusText[row.status]??row.status);
    } else if(row.toFirmware) {
      details.push('固件 '+row.toFirmware);
    }
    return item(
      heading(3,labels[row.kind]??row.kind),p(row.at,{class:'hint'}),
      p(details.join(' · '),{'data-timeline-kind':row.kind}),
      row.notice?p('提示：'+row.notice,{class:'hint'}):null,
    );
  });
  host.replaceChildren(heading(2,'体验位流水',{'data-timeline':id}),
    box(rows.length?list(rows):p('暂无办理记录。')),action(button('返回体验位',back)));
}

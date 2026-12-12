import {heading,item,list,p,box} from './dom.js';

const results={valid:'有效',missed:'无响应',quality:'信号弱',late:'超时',excluded:'区间外'};
const direction={left:'左侧在本次对照中领先',right:'右侧在本次对照中领先',tie:'两侧结果相同',
  insufficient:'有效样本不足，无法判断'};

export function displayComparison(host,data) {
  const title=heading(3,'体验对照',{'data-comparison':String(data.comparable)});
  if(!data.comparable) {
    host.replaceChildren(title,p(data.reason,{class:'problem'}));
    return;
  }
  const changes=(data.capabilityChanges??[]).map(change=>item(
    p('能力 "'+change.skill+'"：左侧'+change.left+' / 右侧'+change.right)));
  host.replaceChildren(
    title,
    p(data.crossVersion?'跨固件版本对照，仍在同一任务口径下比较':'同固件版本对照',
      {'data-cross-version':String(Boolean(data.crossVersion))}),
    p('对照口径 '+data.basis,{'data-basis':true}),
    p(direction[data.outcome],{'data-outcome':data.outcome}),
    p('共同纳入 '+data.common+' 条 · 双侧有效 '+data.numberOfSharedSuccesses+' 条'),
    p('有效率 '+data.rates.left+'% / '+data.rates.right+'%'),
    p('有效响应中位数 '+data.latency.left+' ms / '+data.latency.right+' ms'),
    ...(changes.length?[box(heading(4,'能力承诺变化'),list(changes),{'data-capability-changes':true})]:[]),
    list(data.rows.map(row=>item(heading(4,row.id+' · '+row.second+' 秒'),
      p(results[row.left]+' / '+results[row.right]),
      p(row.basis,{class:'hint','data-event-basis':row.sameBasis}),
      ...(row.lagDifference===null?[]:[p('右侧比左侧 '+row.lagDifference+' ms',{class:'hint'})])))),
  );
}

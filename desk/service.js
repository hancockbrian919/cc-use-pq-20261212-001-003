import {availableScenarios,suggestions,deviceBy,firmwareOptions,profileByFirmware,familyRoadmap} from '../devices/catalog.js';
import {adjust,attempt,choose,ensure,planFirmware,renewFirmware,requireDesk,requireHeld,
  requireScenario,requireUnit,releaseState,switchFirmware,trialProfile,versionIs} from '../trials/rules.js';
import {compare,indexRecord,print,sign} from '../trials/records.js';
import {bands} from '../trials/analysis.js';
import {openStore} from './store.js';
import {deviceIndex,unitOverview} from '../devices/inspection.js';

function clear(trial) {
  return {...trial,state:'idle',scenario:null,device:null,window:null,firmware:null,plan:null,notice:null};
}

export function experience(path,clock=()=>new Date()) {
  const store=openStore(path);

  function deskRows() {
    return store.all();
  }
  function heldMap(except=null) {
    const held=new Map();
    for (const row of deskRows()) {
      if (row.state==='held') held.set(row.device,row.id);
    }
    if (except) {
      const current=deskRows().find(row=>row.id===except);
      if (current?.device) held.delete(current.device);
    }
    return held;
  }
  function occupied(except=null) {
    return new Set(heldMap(except).keys());
  }
  // 固件状态：SQLite 里保存 firmware/plan，持有人由当前办理流水实时推导。
  // 空闲样机的计划立即生效；持有中的样机计划保持挂起，等续办/转版/释放时决断。
  function stateMap() {
    const map=new Map();
    const holders=heldMap();
    for (const unit of store.unitStates()) map.set(unit.id,{...unit});
    for (const row of deskRows()) {
      if(row.state!=='held') continue;
      const device=deviceBy(row.device);
      if (!map.has(device.id)) map.set(device.id,{firmware:device.firmware,plan:null});
    }
    for (const [id,state] of map) {
      const holder=holders.get(id)??null;
      state.holder=holder;
      // 只有空闲样机的计划才立即生效；持有中的计划保持挂起，等值班员决断。
      if (!holder && state.plan && state.plan!==state.firmware) {
        state.firmware=state.plan;
        state.plan=null;
      }
    }
    return map;
  }
  function effectiveUnit(id) {
    const device=requireUnit(id);
    const state=stateMap().get(id);
    const profile=trialProfile(device,state??null);
    const options=firmwareOptions(device);
    return {
      ...device,
      firmware:profile.firmware,
      firmwareTitle:profile.title,
      baseFirmware:device.firmware,
      skills:profile.skills,
      extraCharge:profile.extraCharge,
      firmwareNotice:profile.notice,
      plan:state?.plan??null,
      holder:state?.holder??null,
      roadmap:options.roadmap??[],
    };
  }

  function rooms() {
    return deskRows().map(({id,state,revision,lastCode})=>{
      const desk=requireDesk(id);
      return {id,title:desk.title,state,revision,lastCode};
    });
  }
  function work(id) {
    const {history,...row}=store.group(id);
    const desk=requireDesk(id);
    return {...row,desk:desk.title,scenarios:availableScenarios(desk)};
  }
  function devices(id,scenario) {
    const scene=requireScenario(scenario);
    const desk=requireDesk(id);
    const states=stateMap();
    const used=occupied(id);
    return [
      ...suggestions(desk,scene,used).map(row=>{
        const unit=effectiveUnit(row.id);
        const profile=profileByFirmware(unit.family,unit.firmware,unit.skills);
        return {...row,firmware:unit.firmware,firmwareTitle:unit.firmwareTitle,
          plan:unit.plan,extraCharge:profile.extraCharge,
          requiredCharge:scene.charge+profile.extraCharge};
      }),
    ];
  }
  function sample(id,input) {
    const row=store.group(id);
    const result = attempt(row,input);
    return {...result,bands:bands(requireScenario(row.scenario),result),revision:row.revision};
  }
  function firmwareCandidates(id) {
    const unit=effectiveUnit(id);
    const roadmap=familyRoadmap(unit.family);
    ensure(roadmap,422,'firmware','这台样机暂无分批固件升级计划');
    const holder=unit.holder;
    return {
      id:unit.id,title:unit.title,family:unit.family,
      firmware:unit.firmware,firmwareTitle:unit.firmwareTitle,
      plan:unit.plan,holder:holder?{id:holder,name:requireDesk(holder).title}:null,
      candidates:unit.roadmap.map(version=>({
        ...version,available:version.firmware===unit.firmware||version.firmware===unit.plan,
      })),
    };
  }
  function dispatch(id,kind,key,input) {
    return store.mutate(id,kind,key,input,trial=>{
      // 固件计划针对样机而非试用流水，空闲样机安排计划不消耗试用版次。
      if(kind!=='plan') versionIs(trial,input.revision);
      const at=clock().toISOString();
      const states=stateMap();
      let next;
      let document;
      let stateChange=null;
      let outcome=null;
      if (kind==='choose') {
        next=choose(trial,input,occupied(id),states);
        const unit=requireUnit(input.device);
        stateChange={id:unit.id,state:{...(states.get(unit.id)??{firmware:unit.firmware,plan:null}),holder:id}};
      }
      else if (kind==='window') next=adjust(trial,input);
      else if (kind==='cancel') {
        requireHeld(trial);
        const unit=requireUnit(trial.device);
        stateChange={id:unit.id,state:releaseState(unit,states.get(unit.id))};
        next=clear(trial);
      }
      else if (kind==='plan') {
        const planned=planFirmware(trial,input,states);
        next=planned.next;
        stateChange={id:input.device,state:planned.state};
        outcome=planned.document;
      }
      else if (kind==='renew') {
        const renewed=renewFirmware(trial,states);
        next=renewed.next;
        stateChange={id:trial.device,state:renewed.state};
        outcome=renewed.document;
      }
      else if (kind==='switch') {
        const switched=switchFirmware(trial,states);
        next=switched.next;
        stateChange={id:trial.device,state:switched.state};
        outcome=switched.document;
      }
      else {
        ensure(kind==='sign',404,'action','没有该办理动作');
        document=sign(trial,id+'-'+(trial.revision+1),at);
        const unit=requireUnit(trial.device);
        stateChange={id:unit.id,state:releaseState(unit,states.get(unit.id))};
        next={...clear(trial),lastCode:document.code};
      }
      if (stateChange) {
        const {holder,...persisted}=stateChange.state;
        store.saveState(stateChange.id,persisted);
      }
      // 空闲样机安排固件计划不改变试用流水版次；其余办理照旧递增。
      const step=kind==='plan'&&trial.state!=='held'?0:1;
      const revision=trial.revision+step;
      const history=[...trial.history,{
        kind,at,old:trial.device,device:next.device,record:document?.code??null,
        firmware:outcome?.firmware??(kind==='sign'?document?.firmware:undefined),
        fromFirmware:trial.firmware??undefined,
        toFirmware:next.firmware??undefined,
        status:outcome?.status,notice:outcome?.notice,
      }];
      const response={id,state:next.state,revision,record:document?.code??null,...(outcome??{})};
      return {next:{...next,history,revision},document,response};
    });
  }
  function inventory(filter) {
    const result = deviceIndex(unitOverview(deskRows(),effectiveUnit), filter);
    ensure(result, 422, 'filter', '请选择有效的样机状态。');
    return result;
  }
  function inspect(id) {
    requireUnit(id);
    return unitOverview(deskRows(),effectiveUnit).find(row => row.id === id);
  }
  return {
    rooms,work,devices,sample,dispatch,inventory,inspect,firmwareCandidates,effectiveUnit,
    timeline:id=>store.group(id).history,
    signed:store.signed,
    records:()=>store.records().map(indexRecord),
    comparison:(first,second)=>compare(store.signed(first),store.signed(second)),
    printable:code=>print(store.signed(code)),
    close:store.close,
  };
}

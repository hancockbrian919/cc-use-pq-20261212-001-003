import {scenarioBy,deviceBy,deskBy,compatibility,familyRoadmap,profileByFirmware} from '../devices/catalog.js';
import {observations} from './analysis.js';

export class Problem extends Error {
  constructor(status, code, message, details={}) {
    super(message);
    this.status=status;
    this.code=code;
    this.details=details;
  }
}

export function ensure(ok,status,code,message,details) {
  if (!ok) throw new Problem(status,code,message,details);
}

export function versionIs(group, revision) {
  ensure(Number.isSafeInteger(revision)&&group.revision===revision,409,'stale',
    '体验版次已变更，请重新读取。',{current:group.revision});
}

export function requireDesk(id) {
  const desk=deskBy(id);
  ensure(desk,404,'desk','找不到体验位');
  return desk;
}

export function requireScenario(id) {
  const scenario=scenarioBy(id);
  ensure(scenario,404,'scenario','找不到体验任务');
  return scenario;
}

export function requireUnit(id) {
  const device=deviceBy(id);
  ensure(device,404,'unit','找不到样机');
  return device;
}

export function requireHeld(trial) {
  ensure(trial.state==='held',409,'idle','先选定并领取样机');
  return trial;
}

function position(raw,limit) {
  return Number.isInteger(raw)&&raw>=0&&raw<=limit;
}

export function windowFor(scenario,input) {
  const {from,through}=input;
  ensure(position(from,scenario.range) && position(through,scenario.range)&&through>from,422,
    'window','采样范围须落在任务范围内，且结束晚于开始');
  return {from,through};
}

export function choose(trial, input, occupied, states = new Map()) {
  const desk=requireDesk(trial.id);
  const scenario=requireScenario(input.scenario);
  const device=requireUnit(input.device);
  const profile=trialProfile(device,states.get(device.id));
  const fit=compatibility(desk,device,scenario,!occupied.has(device.id),profile);
  ensure(fit.ready,409,'compatibility','无法领取这台样机',{reasons:fit.reasons});
  return {...trial,state:'held',scenario:scenario.id,device:device.id,
    firmware:profile.firmware,plan:states.get(device.id)?.plan??null,notice:null,
    window:{from:0,through:scenario.range}};
}

export function trialProfile(device,state=null) {
  const firmware=state?.firmware??device.firmware;
  return profileByFirmware(device.family,firmware,device.skills);
}

export function requireRoadmapUnit(device,target) {
  const roadmap=familyRoadmap(device.family);
  ensure(roadmap,422,'firmware','这台样机暂无分批固件升级计划');
  const version=roadmap.versions.find(row=>row.firmware===target);
  ensure(version,422,'firmware','所选固件不在该样机的升级批次内',{available:roadmap.versions.map(row=>row.firmware)});
  return version;
}

export function planFirmware(trial,input,states) {
  const device=requireUnit(input.device);
  const heldBy=[...states.entries()]
    .filter(([,state])=>state.holder)
    .map(([unitId,state])=>({unitId,desk:state.holder}));
  const current=heldBy.find(row=>row.unitId===device.id);
  ensure(!current || current.desk===trial.id,409,'held','样机正在另一体验位使用，无法调整固件计划');
  const version=requireRoadmapUnit(device,input.firmware);
  const nextState={...(states.get(device.id)??{firmware:device.firmware,plan:null}),plan:input.firmware};
  const heldHere=current?.desk===trial.id;
  const document={
    device:device.id,firmware:input.firmware,
    status:heldHere?'planned':'scheduled',
    notice:version.notice,
  };
  if (heldHere) return {next:{...trial,plan:input.firmware,notice:null},state:nextState,document};
  return {next:trial,state:nextState,document};
}

export function renewFirmware(trial,states) {
  requireHeld(trial);
  const device=requireUnit(trial.device);
  const state=states.get(device.id);
  ensure(state?.plan,409,'plan','该样机没有待生效的固件升级计划');
  ensure(state.plan!==state.firmware,409,'plan','升级计划仍指向当前固件，无需续办');
  return {
    next:{...trial,plan:null,notice:null},
    state:{...state,plan:null},
    document:{device:device.id,firmware:state.firmware,status:'renewed',
      notice:'继续沿用 '+state.firmware+' 固件，旧版能力承诺保持不变；升级计划已撤回。'},
  };
}

export function switchFirmware(trial,states) {
  requireHeld(trial);
  const device=requireUnit(trial.device);
  const state=states.get(device.id);
  ensure(state?.plan,409,'plan','该样机没有待生效的固件升级计划');
  ensure(state.plan!==state.firmware,409,'plan','升级计划仍指向当前固件，无需转版');
  const version=requireRoadmapUnit(device,state.plan);
  const scenario=requireScenario(trial.scenario);
  const profile=profileByFirmware(device.family,version.firmware,device.skills);
  const fit=compatibility(requireDesk(trial.id),device,scenario,true,profile);
  ensure(fit.ready,409,'compatibility','新版固件下无法继续这项体验',{reasons:fit.reasons});
  return {
    next:{...trial,firmware:version.firmware,plan:null,notice:version.notice,
      window:{from:0,through:scenario.range}},
    state:{firmware:version.firmware,plan:null,holder:trial.id},
    document:{device:device.id,firmware:version.firmware,status:'switched',notice:version.notice},
  };
}

export function releaseState(device,state) {
  if (!state?.plan || state.plan===state.firmware) {
    return state?{...state,plan:null,holder:null}:{firmware:device.firmware,plan:null,holder:null};
  }
  requireRoadmapUnit(device,state.plan);
  return {firmware:state.plan,plan:null,holder:null};
}

export function attempt(trial,window) {
  requireHeld(trial);
  const scenario=requireScenario(trial.scenario);
  const device=requireUnit(trial.device);
  const profile=profileByFirmware(device.family,trial.firmware,device.skills);
  return observations(scenario,device,windowFor(scenario,window),profile);
}

export function adjust(trial,input) {
  requireHeld(trial);
  return {...trial,window:windowFor(requireScenario(trial.scenario),input)};
}

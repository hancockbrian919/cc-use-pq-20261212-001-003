import {attempt,ensure,requireScenario,requireUnit} from './rules.js';
import {bands,compareRuns} from './analysis.js';
import {profileByFirmware} from '../devices/catalog.js';

export function sign(trial, code, at) {
  const summary=attempt(trial,trial.window);
  ensure(summary.sufficient,409,'insufficient','采样不足，请扩大体验区间',{
    considered:summary.considered,counts:summary.counts,
  });
  const device=requireUnit(trial.device);
  const scenario=requireScenario(trial.scenario);
  const profile=profileByFirmware(device.family,trial.firmware,device.skills);
  return {
    code,desk:trial.id,at,scenario:scenario.id,scenarioTitle:scenario.title,
    device:device.id,deviceName:device.title,serial:device.serial,
    firmware:profile.firmware,firmwareTitle:profile.title,firmwareNotice:profile.notice,
    capabilities:{skills:profile.skills,tuning:profile.tuning},
    basis:{
      scenario:scenario.id,
      window:summary.window,
      requiredCharge:scenario.charge+profile.extraCharge,
      scenarioCharge:scenario.charge,
      extraCharge:profile.extraCharge,
      thresholds:{minSamples:scenario.minSamples,minQuality:scenario.minQuality,maxLatency:scenario.maxLatency},
    },
    window:summary.window,summary:{...summary,bands:bands(scenario,summary)},
  };
}

export function indexRecord(record) {
  const {code,desk,at,scenario,scenarioTitle,deviceName,firmware,window}=record;
  return {code,desk,at,scenario,scenarioTitle,deviceName,firmware,window};
}

export function compare(left,right) {
  ensure(left.code!==right.code,422,'same_record','请选择不同的试用记录');
  return {left:indexRecord(left),right:indexRecord(right),...compareRuns(left,right)};
}

export function print(record) {
  const format=value=>value===null?'无':String(value);
  const basis=record.basis;
  const lines=[
    '穿戴体验记录',record.code,record.scenarioTitle,record.deviceName,
    '固件 '+record.firmware+(record.firmwareTitle?'（'+record.firmwareTitle+'）':''),
    '实际能力 '+record.capabilities.skills.join('、'),
    '采样依据 同一任务 '+record.scenario+'，采样范围 '+record.window.from+' 至 '+record.window.through+' 秒',
  ];
  if (basis) {
    lines.push('耗电要求 任务基准 '+basis.scenarioCharge+'% + 固件附加 '+basis.extraCharge+'% = '+basis.requiredCharge+'%');
    lines.push('签发门槛 最少样本 '+basis.thresholds.minSamples+' · 信号 ≥ '+basis.thresholds.minQuality+
      ' · 响应 ≤ '+basis.thresholds.maxLatency+' ms');
  }
  if (record.firmwareNotice) lines.push('固件说明 '+record.firmwareNotice);
  lines.push(
    '序列号 '+record.serial,'签发 '+record.at,
    '采样范围 '+record.window.from+' 至 '+record.window.through+' 秒',
    '总样本 '+record.summary.considered,
    '有效比例 '+format(record.summary.successRate)+'%',
    '中位响应 '+format(record.summary.medianLatency)+' ms',
    '',
    ...record.summary.included.map(row=>[row.id,row.second,row.response,row.quality,row.result].join('\t')),
    '',
  );
  return lines.join('\n');
}

export type RaceClass='S'|'A12'|'A3';
export const RACE_CLASS_LABELS:Record<RaceClass,string>={S:'S級',A12:'A級1・2班',A3:'A級3班'};
export function matchesHistoryClass(historyClass:string,targetClass?:string){
 if(targetClass===undefined)return true;
 const target=classBucket(targetClass);
 return target!==null&&classBucket(historyClass)===target;
}
export function classBucket(value:string):RaceClass|null{
 const c=(value||'').normalize('NFKC').trim();
 if(['SS','S1','S2'].includes(c))return 'S';
 if(['A1','A2'].includes(c))return 'A12';
 if(c==='A3')return 'A3';
 return null;
}
export function verifiedRaceClass(entries:{class:string}[]|undefined):RaceClass|null{
 if(!entries?.length)return null;
 const classes=entries.map(e=>classBucket(e.class));
 return classes.every(c=>c!==null&&c===classes[0])?classes[0]:null;
}
// User-approved equivalences apply to the complete stage name only.
// Initial-day specials and other named stages must not match by substring.
export function canonicalStage(stage:string):string{
 const aliases:Record<string,string>={
  '特一般':'一般','特選':'選抜','特予選':'予選',
  '一予選':'一次予選','二予':'二次予選','二予選':'二次予選',
  '初特選':'初日特選','特秀':'特別優秀'
 };
 return aliases[stage]??stage;
}
export function raceTypeKey(raw:string,verified:RaceClass|null):string|null{
 const label=(raw||'').normalize('NFKC').trim();if(!label)return null;
 let explicit:RaceClass|null=null;let stage=label;
 if(label.startsWith('A級チャレンジ')){explicit='A3';stage=label.slice('A級チャレンジ'.length);}
 else if(label.startsWith('チャレンジ')){explicit='A3';stage=label.slice('チャレンジ'.length);}
 else if(label.startsWith('S級')){explicit='S';stage=label.slice(2);}
 else if(label.startsWith('A級')){explicit='A12';stage=label.slice(2);}
 if(explicit)return verified&&verified!==explicit?null:explicit+'|'+canonicalStage(stage);
 return verified?verified+'|'+canonicalStage(stage):null;
}
export function resolvedRaceType(race:{type:string;entries?:{class:string}[]}):string{
 const key=raceTypeKey(race.type,verifiedRaceClass(race.entries));if(!key)return race.type;
 const [bucket,stage]=key.split('|');const display=stage==='一般'?'一般・特一般':stage==='選抜'?'選抜・特選':stage;return ({S:'S級',A12:'A級',A3:'チャレンジ'} as Record<string,string>)[bucket]+display;
}

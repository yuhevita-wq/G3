'use client';
import {useMemo,useState} from 'react';
import {summarize,type Entry,type History,type Race} from '@/lib/bank';
import {bankLength,roleOfCar,ROLE_NAMES,type LineRole} from '@/lib/rider-context';
import {relationshipStats,type RelationshipMode} from '@/lib/relationships';
import {matchesHistoryClass} from '@/lib/race-type';
import {classScopeLabel} from '@/lib/result-filters';
type Loaded={entry:Entry;history:History[];matched:boolean};
const pct=(n:number|null)=>n===null?'—':n.toFixed(1)+'%';
const modes:{key:RelationshipMode;name:string;description:string}[]=[
 {key:'opponent',name:'対戦・共走',description:'同じレースを双方が実出走した記録。同ラインで走った場合も含みます。'},
 {key:'differentLine',name:'別線で対戦',description:'並びが確認でき、別々のラインで双方が実出走した記録。'},
 {key:'sameLine',name:'同ライン連係',description:'同じラインで双方が実出走した記録。前後の順番は問わず集計します。'},
 {key:'behind',name:'相手の直後で連係',description:'自分がこの相手のすぐ後ろに付き、双方が実出走した記録。単に同じラインだった場合とは分けます。'}
];
export default function ContextDetailsPanel({inputs,race,tracks,types,start,grade,sameClass}:{inputs:Loaded[];race:Race;tracks:string[];types:string[];start:string;grade:boolean;sameClass:boolean}){
 const [car,setCar]=useState(inputs.find(x=>x.matched&&!x.entry.absent)?.entry.car??inputs[0]?.entry.car??1);
 const [mode,setMode]=useState<RelationshipMode>('opponent');const [evidence,setEvidence]=useState<number|null>(null);
 const subject=inputs.find(x=>x.entry.car===car)??inputs[0];
 const targetClass=sameClass?subject.entry.class:undefined;
 const available=subject.history.filter(h=>h[0]>=start&&h[0]<race.date&&(!grade||!!race.grade&&h[4]===race.grade)&&matchesHistoryClass(h[5],targetClass));
 const known=available.reduce((n,h)=>n+(h[12]?h[6]:0),0),unknown=available.reduce((n,h)=>n+(!h[12]?h[6]:0),0);
 const roleRows=useMemo(()=>(Object.keys(ROLE_NAMES) as LineRole[]).map(role=>({role,stats:summarize(subject.history.filter(h=>h[12]===role),race,{track:false,type:false,day:false},tracks,types,start,grade,subject.entry.car,targetClass)})),[subject,race,tracks,types,start,grade,targetClass]);
 const peerRows=useMemo(()=>inputs.filter(x=>x.entry.car!==subject.entry.car).map(peer=>({peer,stats:peer.entry.id===undefined?null:relationshipStats(subject.history,race,peer.entry.id,mode,tracks,types,start,grade,targetClass)})),[inputs,subject,race,mode,tracks,types,start,grade,targetClass]);
 const currentLine=race.lines?.find(l=>l.includes(subject.entry.car));const currentPosition=currentLine?.indexOf(subject.entry.car)??-1;
 const front=currentPosition>0?inputs.find(x=>x.entry.car===currentLine![currentPosition-1])?.entry:null;
 const role=roleOfCar(race.lines,subject.entry.car);const length=bankLength(race.track,race.date);
 function download(){const rows=[['レースID','基準日（当日除外）','集計開始','集計グレード','集計級区分','モード','対象選手','相手','共走数','自分1着','自分2着','自分3着','自分2連対率','自分2・3着率','自分先着','相手先着','同着','比較不能','先着比較の分母','先着率','2人とも3着以内','2人とも3着以内率'],...peerRows.map(({peer,stats:s})=>[race.id,race.date,start,grade?race.grade:'全グレード',sameClass?classScopeLabel([subject.entry]):'全級区分',mode,subject.entry.name,peer.entry.name,s?.starts??'',s?.first??'',s?.second??'',s?.third??'',pct(s?.top2??null),pct(s?.secondThirdPct??null),s?.ahead??'',s?.behind??'',s?.tied??'',s?.uncomparable??'',s?.compared??'',pct(s?.aheadPct??null),s?.bothTop3??'',pct(s?.bothTop3Pct??null)])];const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(c=>'"'+String(c).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`haruq_${race.id}_${subject.entry.car}_${mode}.csv`;a.click();URL.revokeObjectURL(url);}
 const activeMode=modes.find(m=>m.key===mode)!;
 return <section className="context-panel" aria-label="役割別と対戦・連係の成績"><div className="context-heading"><h3>役割別・対戦相手・連係相手を調べる</h3><label>対象選手 <select aria-label="役割・対戦を調べる選手" value={subject.entry.car} onChange={e=>{setCar(Number(e.target.value));setEvidence(null);}}>{inputs.map(x=><option key={x.entry.car} value={x.entry.car}>{x.entry.car} {x.entry.name}</option>)}</select></label></div>
 <p className="context-description">対象期間：{start}から{race.date}の前日まで、{grade?`同グレード ${race.grade}`:'全グレード'} ／ {sameClass?`${classScopeLabel([subject.entry])}限定`:'全級区分'}。以下の役割・相手別成績は、この期間全体の実績です。</p>
 <div className="context-current"><strong>{subject.entry.car} {subject.entry.name}</strong><span>今回：{role?ROLE_NAMES[role]:'並び未確認'}{front?` ／ 前の選手 ${front.car} ${front.name}`:''} ／ {length?`${length}m`:'周長不明'}</span></div>
 <h4>ライン役割別の内訳</h4><p className="context-description">保存済みの公開並び予想に基づきます。役割確認済み {known}走 ／ 役割不明 {unknown}走。不明分は各役割の率から除外します。</p>
 <div className="table-wrap"><table><thead><tr><th>役割</th><th>出走</th><th>1着</th><th>2着</th><th>3着</th><th>2連対率</th><th>2・3着率</th><th>3連対率</th></tr></thead><tbody>{roleRows.map(({role:r,stats:s})=><tr key={r} className={role===r?'current-role':''}><td><strong>{ROLE_NAMES[r]}</strong>{role===r&&<small className="evidence-count">今回の役割</small>}</td><td>{s.starts}走</td><td>{s.first}回</td><td>{s.second}回</td><td>{s.third}回</td><td>{pct(s.top2)}</td><td>{pct(s.starts?100*(s.second+s.third)/s.starts:null)}</td><td>{pct(s.top3)}</td></tr>)}</tbody></table></div>
 <div className="relationship-heading"><h4>今回の出走相手との実績</h4><button className="outline-button" onClick={download}>相手別CSV</button></div>
 <div className="relationship-tabs" role="group" aria-label="相手との関係">{modes.map(m=><button key={m.key} className={mode===m.key?'scope active':'scope'} aria-pressed={mode===m.key} onClick={()=>{setMode(m.key);setEvidence(null);}}>{m.name}</button>)}</div>
 <p className="context-description">{activeMode.description}「先着率」は着順を比較できる共走だけを分母にします。落車・失格など着順比較ができない記録は比較不能に分けます。</p>
 {!subject.matched&&<p className="reference-status">対象選手の履歴を照合できていません。</p>}
 <div className="table-wrap"><table><thead><tr><th>相手</th><th>共走</th><th>自分の1・2・3着</th><th>自分の2連対率</th><th>自分の2・3着率</th><th>先着／後着／同着</th><th>先着率<small>比較可能数を分母</small></th><th>2人とも3着以内</th><th>内訳</th></tr></thead><tbody>{peerRows.map(({peer,stats:s})=><tr key={peer.entry.car}><td><strong>{peer.entry.car} {peer.entry.name}</strong>{front?.car===peer.entry.car&&<small className="evidence-count">今回の前の選手</small>}{!peer.matched&&<small className="no-match">選手未照合</small>}</td><td>{s?`${s.starts}走`:'—'}</td><td>{s?`${s.first}・${s.second}・${s.third}回`:'—'}</td><td>{pct(s?.top2??null)}</td><td>{pct(s?.secondThirdPct??null)}</td><td>{s?`${s.ahead}／${s.behind}／${s.tied}`:'—'}{s&&s.uncomparable>0&&<small className="evidence-count">比較不能 {s.uncomparable}走</small>}</td><td>{pct(s?.aheadPct??null)}{s&&<small className="evidence-count">比較可能 {s.compared}走</small>}</td><td>{s?`${s.bothTop3}回 / ${pct(s.bothTop3Pct)}`:'—'}</td><td><button className="text-button" disabled={!s?.starts} aria-expanded={evidence===peer.entry.car} onClick={()=>setEvidence(evidence===peer.entry.car?null:peer.entry.car)}>対象レース</button></td></tr>)}</tbody></table></div>
 {peerRows.find(x=>x.peer.entry.car===evidence)?.stats&&<div className="relationship-evidence"><h4>{subject.entry.name} × {inputs.find(x=>x.entry.car===evidence)?.entry.name} の対象レース</h4><div className="table-wrap"><table><thead><tr><th>日付</th><th>バンク</th><th>種別</th><th>自分の着順</th><th>相手の着順</th><th>出典</th></tr></thead><tbody>{peerRows.find(x=>x.peer.entry.car===evidence)!.stats!.history.map(h=>{const id=inputs.find(x=>x.entry.car===evidence)?.entry.id;const peer=h[17]?.find(p=>p[0]===id);return <tr key={h[11]}><td>{h[0]}</td><td>{tracks[h[1]]}</td><td>{types[h[2]]}</td><td>{h[9]??'着順比較不可'}</td><td>{peer?.[1]??'着順比較不可'}</td><td><a href={`https://keirin.kdreams.jp/kaisai/${h[0].replaceAll('-','/')}/`} target="_blank" rel="noreferrer">レースID {h[11]}</a></td></tr>;})}</tbody></table></div></div>}
 {mode!=='opponent'&&peerRows.find(x=>x.stats)?.stats&&<p className="context-description">この選手の並び確認済み {peerRows.find(x=>x.stats)!.stats!.relationshipKnownStarts}走 ／ 並び不明 {peerRows.find(x=>x.stats)!.stats!.relationshipUnknownStarts}走。確認できない共走を「連係なし」や「別線」として数えません。</p>}
 <p className="context-description">同じ相手でも当時の役割や対戦メンバーは異なります。表示は保存済み実績の集計です。0走は未経験の断定ではなく、この収録データで対象記録がないことを示します。</p></section>;
}

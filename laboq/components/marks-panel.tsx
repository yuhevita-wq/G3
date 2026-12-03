'use client';
import {AXIS_CATALOG,axisOfScope} from '@/lib/axis-catalog';
import {useMemo} from 'react';
import {AXIS_PRIORITY} from '@/lib/independent-reference';
import {riderMarks,type MarkInput} from '@/lib/marks';
import {resolvedRaceType} from '@/lib/race-type';
import {resultFilterLabel} from '@/lib/result-filters';
import {bankLength,roleOfCar,ROLE_NAMES,BANK_LENGTH_SOURCE} from '@/lib/rider-context';
import {type Race,type Scope} from '@/lib/bank';
const pct=(n:number|null)=>n===null?'—':n.toFixed(1)+'%';
export default function MarksPanel({inputs,race,tracks,types,start,grade,scope,sameClass}:{inputs:MarkInput[];race:Race;tracks:string[];types:string[];start:string;grade:boolean;scope:Scope;sameClass:boolean}){
 const rows=useMemo(()=>riderMarks(inputs,race,tracks,types,start,grade,scope,sameClass),[inputs,race,tracks,types,start,grade,scope,sameClass]);
 const selectedAxis=AXIS_CATALOG.find(a=>a.id===axisOfScope(scope));
 const basis=selectedAxis?.name??'通算';
 const length=bankLength(race.track,race.date);
 const columns=[{key:'type',label:'種別別'},{key:'length',label:length===null?'同周長（不明）':`同周長 ${length}m`},{key:'role',label:'今回と同じ役割'}] as const;
 return <section className="marks-panel"><div className="marks-heading"><div><span className="new-tag">RIDER MARKS</span><h3>選手の印 — {basis}</h3></div><span className="mark-legend">◎ ○ ▲ △</span></div>
 <p className="marks-foot">集計条件：{resultFilterLabel({grade,sameClass},race)}</p>
 <p className="marks-foot">買い目では12項目を同格に扱います。各項目の印は同じ2段階ルールで計算し、資料不足の項目をほかの項目の成績で埋めません。</p>
 {selectedAxis&&<p className="marks-description">{selectedAxis.description}</p>}
 <p className="marks-description">{race.entries?.filter(e=>!e.absent).length===9?'9車専用：過去も9車で実出走が確認できる成績だけを使用。':''}選択中の「{basis}」で、◎・○は2連対率、▲・△は残る選手の2・3着率を優先します。条件を切り替えると印も再計算します。</p>
 <p className="marks-foot">同レース種別：{resolvedRaceType(race)}。級を区別し、同義の表記は合算します。初日特選は通常の特選と分けます。同周長は当場を含み、333mと335mは別です。<a href={BANK_LENGTH_SOURCE} target="_blank" rel="noreferrer">周長の出典</a></p>
 {scope.role&&!race.lines&&<p className="reference-status">今回の並びが未確認のため、役割別の印は保留しています。</p>}
 <div className="table-wrap"><table><thead><tr><th>印</th><th className="sticky-col">選手</th>{columns.map(c=><th key={c.key} className={scope[c.key]?'selected-axis':''}>{c.label}<small>買い目では{AXIS_PRIORITY[c.key]}</small><small>3連対率 / 出走数</small></th>)}{scope.extra&&<th>今回の照合条件</th>}<th className="emphasis">2連対率<small>◎・○の基準 / 1・2着</small></th><th className="emphasis">2・3着率<small>▲・△の基準 / 2・3着</small></th></tr></thead><tbody>{rows.map(r=>{const role=roleOfCar(race.lines,r.entry.car);return <tr key={r.entry.car}><td><span className={'rider-mark '+(r.mark==='◎'?'primary-mark':r.mark==='○'?'secondary-mark':'')} aria-label={`${r.entry.name}の印 ${r.mark}`}>{r.mark}</span></td><td className="sticky-col"><div className="rider-cell"><span className={'car car-'+r.entry.car}>{r.entry.car}</span><div><strong>{r.entry.name}</strong><small>{r.entry.pref} / {r.entry.term}期 / {r.entry.class}</small>{r.status!=='参考評価'&&<small className="no-match">{r.status}</small>}</div></div></td>{columns.map(c=>{const a=c.key==='length'?r.length:c.key==='role'?r.role:r.axes[c.key];return <td key={c.key} className={scope[c.key]?'selected-axis':''}>{pct(a.top3)}<small className="evidence-count">{a.starts}走{c.key==='role'?` / ${role?ROLE_NAMES[role]:'役割不明'}`:''}</small></td>;})}{scope.extra&&<td>{race.axisContext?.[r.entry.car]?.[scope.extra]??'条件資料不足'}</td>}<td className="emphasis"><strong>{pct(r.top2Rate)}</strong><small className="evidence-count">{r.selected?.starts??0}走</small></td><td className="emphasis"><strong>{pct(r.secondThirdRate)}</strong><small className="evidence-count">{r.selected?.starts??0}走</small></td></tr>;})}</tbody></table></div>
 <p className="marks-foot">印は着順の指定ではありません。選択条件の2連対率上位2人に◎・○、その2人を除く2・3着率上位2人に▲・△を付けます。同率なら出走数、2連対率、勝率の順。すべて同じ場合や実績がない場合は保留します。役割が不明な過去出走を単騎として数えることはありません。</p></section>;
}

'use client';
import {Fragment,useMemo,useState} from 'react';
import type {Race} from '@/lib/bank';
import {BANK_GEOMETRIES} from '@/lib/bank-condition-data';
import {angleLabel,angleDifferenceLabel,bankConditionAt,compareBanks,geometryDifference,geometryFor,type BankInput,type BankGeometry} from '@/lib/bank-condition-comparison';
import styles from './bank-condition-panel.module.css';

type Props={inputs:BankInput[];race:Race;tracks:string[];types:string[];start:string;grade:boolean;sameClass:boolean};
type Metric='straightM'|'centerArcseconds'|'straightArcseconds';
const pct=(n:number|null)=>n===null?'—':n.toFixed(1)+'%';
const distance=(n:number)=>`${n>0?'+':n<0?'−':'±'}${Math.abs(n).toFixed(1)}m`;
type Stats=ReturnType<typeof compareBanks>[number]['currentStats'];
function StatCells({stats,documented,unverified,only}:{stats:Stats;documented:number;unverified:number;only:boolean}){
 return <><td><strong>{stats.starts}走</strong><small className={styles.sub}>条件確認 {documented}走<br/>時点未確認 {unverified}走{only?'（除外）':''}</small></td><td>{stats.first} / {stats.second} / {stats.third}</td><td>{pct(stats.top2)}</td><td>{pct(stats.starts?100*(stats.second+stats.third)/stats.starts:null)}</td><td><strong>{pct(stats.top3)}</strong></td></>;
}
function GeometryCard({geometry,title}:{geometry:BankGeometry;title:string}){
 return <div className={styles.geometry}><small>{title}</small><strong>{geometry.track.replace('競輪','')}</strong><dl><div><dt>みなし直線</dt><dd>{geometry.straightM.toFixed(1)}m</dd></div><div><dt>センター部カント</dt><dd>{angleLabel(geometry.centerArcseconds)}</dd></div><div><dt>直線部カント</dt><dd>{angleLabel(geometry.straightArcseconds)}</dd></div></dl></div>;
}
export default function BankConditionPanel({inputs,race,tracks,types,start,grade,sameClass}:Props){
 const [comparison,setComparison]=useState(''),[metric,setMetric]=useState<Metric>('straightM'),[onlyDocumented,setOnlyDocumented]=useState(false),[detailCar,setDetailCar]=useState<number|null>(null);
 const target=geometryFor(race.track),other=geometryFor(comparison),targetState=bankConditionAt(race.track,race.date);
 const candidates=useMemo(()=>target?BANK_GEOMETRIES.filter(g=>g.track!==target.track).map(g=>({geometry:g,difference:geometryDifference(target,g)})).sort((a,b)=>Math.abs(a.difference[metric])-Math.abs(b.difference[metric])||a.geometry.track.localeCompare(b.geometry.track,'ja')):[],[target,metric]);
 const rows=useMemo(()=>compareBanks(inputs,race,other?.track??null,tracks,types,start,grade,sameClass,onlyDocumented),[inputs,race,other,tracks,types,start,grade,sameClass,onlyDocumented]);
 const detail=rows.find(r=>r.entry.car===detailCar);
 const detailHistory=detail?[...detail.current.history,...(detail.other?.history??[])].filter(h=>!onlyDocumented||bankConditionAt(tracks[h[1]],h[0]).historical).sort((a,b)=>b[0].localeCompare(a[0])||(b[11]??'').localeCompare(a[11]??'')):[];
 return <section className={`context-panel ${styles.panel}`} aria-labelledby="bank-condition-title">
  <div className="context-heading"><h3 id="bank-condition-title">バンク条件・過去成績の比較 <span className={styles.badge}>仮実装・観測用</span></h3></div>
  <p className="context-description">3項目の数値差を見て比較するバンクを選び、今回の出走選手の実績を並べます。各バンクの成績は別々に表示します。</p>
  {!target?<p role="status">今回のバンクは諸元台帳に未収録です。</p>:<>
   <div className={styles.cards}><GeometryCard geometry={target} title="今回のバンク"/>{other?<GeometryCard geometry={other} title="選択した比較先"/>:<div className={styles.placeholder}>下の一覧から比較するバンクを選択</div>}</div>
   <p className={styles.note}>仕様の確認日：{target.checkedOn} ／ 今回の開催時点：{targetState.historical?'改修後の仕様と期間を確認':'仕様の適用期間は未確認'}。以下の数値差は公開台帳の値を比較しています。</p>
   <div className={styles.controls}><label>差を並べ替える項目 <select value={metric} onChange={e=>setMetric(e.target.value as Metric)}><option value="straightM">みなし直線距離</option><option value="centerArcseconds">センター部カント</option><option value="straightArcseconds">直線部カント</option></select></label>{other&&<button type="button" className="text-button" onClick={()=>{setComparison('');setDetailCar(null);}}>比較先を解除</button>}</div>
   <p className={styles.note}>選んだ1項目の差が小さい順です。差の＋は今回より長い・傾斜が大きいことを表します。</p>
   <div className={`table-wrap ${styles.candidates}`} tabIndex={0} aria-label="比較するバンクの一覧"><table><thead><tr><th>比較先を選択</th><th>みなし直線 / 差</th><th>センター部 / 差</th><th>直線部 / 差</th></tr></thead><tbody>{candidates.map(({geometry:g,difference:d})=><tr key={g.code} className={comparison===g.track?styles.selected:undefined}><td><label className={styles.choice}><input type="radio" name="comparison-bank" value={g.track} checked={comparison===g.track} onChange={()=>{setComparison(g.track);setDetailCar(null);}}/>{g.track.replace('競輪','')}</label></td><td>{g.straightM.toFixed(1)}m<small className={styles.sub}>{distance(d.straightM)}</small></td><td>{angleLabel(g.centerArcseconds)}<small className={styles.sub}>{angleDifferenceLabel(d.centerArcseconds)}</small></td><td>{angleLabel(g.straightArcseconds)}<small className={styles.sub}>{angleDifferenceLabel(d.straightArcseconds)}</small></td></tr>)}</tbody></table></div>
   <div className={styles.controls}><label className={styles.choice}><input type="checkbox" checked={onlyDocumented} onChange={e=>setOnlyDocumented(e.target.checked)}/>当時の仕様を確認できた走りだけ表示</label></div>
   <p className="context-description">集計：{start}〜{race.date}の前日 ／ {grade?`同グレード ${race.grade}`:'全グレード'} ／ {sameClass?'選手ごとに同じ級区分':'全級区分'}。期間・グレード・級区分は下の「印・成績の切り替え」の設定と連動します。</p>
   <p className={styles.note}>{onlyDocumented?'当時仕様が未確認の走りを集計から外しています。':'バンク別の全実績を表示しています。時点未確認の走りも含むため、数値条件への適性が確認された成績とは区別してください。'} 0走の率は「—」、出走があって入着ゼロなら0%です。</p>
   <div className={`table-wrap ${styles.results}`} tabIndex={0} aria-label="選手ごとのバンク別成績比較"><table>
    <thead><tr><th>今回の選手</th><th>バンク</th><th>実出走 / 条件確認</th><th>1 / 2 / 3着</th><th>2連対率</th><th>2・3着率</th><th>3連対率</th><th>各走</th></tr></thead>
    <tbody>{rows.map(r=><Fragment key={r.entry.car}>
     <tr data-bank="current"><td rowSpan={2}><strong>{r.entry.car} {r.entry.name}</strong><small className={styles.sub}>{r.entry.class}{r.entry.absent?' ／ 今回欠場':''}{!r.matched?' ／ 履歴未照合':''}</small></td><td>{target.track.replace('競輪','')}<small className={styles.sub}>今回</small></td>{r.matched?<StatCells stats={r.currentStats} documented={r.current.documented.starts} unverified={r.current.unverified.starts} only={onlyDocumented}/>:<td colSpan={5}>履歴未照合</td>}<td rowSpan={2}><button type="button" className="text-button" disabled={!r.matched} aria-expanded={detailCar===r.entry.car} onClick={()=>setDetailCar(detailCar===r.entry.car?null:r.entry.car)}>対象走</button></td></tr>
     <tr><td>{other?.track.replace('競輪','')??'未選択'}<small className={styles.sub}>比較先</small></td>{r.otherStats&&r.other?(r.matched?<StatCells stats={r.otherStats} documented={r.other.documented.starts} unverified={r.other.unverified.starts} only={onlyDocumented}/>:<td colSpan={5}>履歴未照合</td>):<td colSpan={5}>比較先を選択してください</td>}</tr>
    </Fragment>)}</tbody></table></div>
   {detail&&<div className={styles.details}><h4>{detail.entry.name}の対象走 <small>実出走 {detailHistory.filter(h=>h[6]).length}走 ／ 欠場 {detailHistory.reduce((n,h)=>n+h[7],0)}件 ／ 結果未確認 {detailHistory.reduce((n,h)=>n+h[8],0)}件</small></h4><div className={`table-wrap ${styles.history}`} tabIndex={0} aria-label={`${detail.entry.name}の対象走`}><table><thead><tr><th>日付 / バンク</th><th>種別 / 当時級班</th><th>結果</th><th>バンク条件との紐づけ</th><th>レース</th></tr></thead><tbody>{detailHistory.map((h,i)=>{const b=bankConditionAt(tracks[h[1]],h[0]);return <tr key={`${h[11]??h[0]}-${i}`}><td>{h[0]}<small className={styles.sub}>{tracks[h[1]]}</small></td><td>{types[h[2]]}<small className={styles.sub}>{h[4]||'グレード不明'} / {h[5]}</small></td><td>{h[7]?'欠場':h[8]?'結果未確認':h[9]!==null?`${h[9]}着`:'着順なし（実出走）'}</td><td>{b.historical?<><strong>当時仕様確認</strong><small className={styles.sub}>{b.historical.straightM.toFixed(1)}m / {angleLabel(b.historical.centerArcseconds)} / {angleLabel(b.historical.straightArcseconds)}</small></>:<>時点未確認<small className={styles.sub}>公開台帳への参照あり</small></>}</td><td>{h[11]?<a href={`https://keirin.kdreams.jp/${BANK_GEOMETRIES.find(g=>g.track===tracks[h[1]])?.sources[0]?.url.split('/').filter(Boolean).at(-1)??''}/racedetail/${h[11]}/`} target="_blank" rel="noreferrer">{h[11]}</a>:'レースIDなし'}</td></tr>;})}{!detailHistory.length&&<tr><td colSpan={5}>指定範囲に対象走はありません。</td></tr>}</tbody></table></div></div>}
   <details className={styles.sources}><summary>仕様の出典・確認状況</summary>{[target,...(other?[other]:[])].map(g=><div key={g.code}><strong>{g.track}</strong><p>{g.sourceVerification==='venue_material_crosschecked'?'公式資料等とも仕様を照合':'運営サービスの公開仕様を記録'}。当時の適用期間の確認は別判定です。</p>{g.sources.map((s,i)=><a key={`${s.url}-${i}`} href={s.url} target="_blank" rel="noreferrer">{s.label} ↗ </a>)}{g.notes.map((n,i)=><p key={i}>{n}</p>)}</div>)}</details>
  </>}
 </section>;
}

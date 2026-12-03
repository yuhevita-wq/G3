'use client';
import {useEffect,useState} from 'react';
import type {Race} from '@/lib/bank';
import type {EvidenceAxis} from '@/lib/composite-reference';
import type {RaceResult} from '@/lib/race-result';
import {resultFilterLabel} from '@/lib/result-filters';
export default function RaceResultPanel({race,axes,grade,sameClass,onResult,basisLabel}:{race:Race;axes:EvidenceAxis[];grade:boolean;sameClass:boolean;onResult:(result:RaceResult|null)=>void;basisLabel?:string}){
 const [result,setResult]=useState<RaceResult|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const ctrl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  setResult(null);onResult(null);setError('');setLoading(true);
  async function load(){
   try{
    const response=await fetch(`/api/result?id=${race.id}`,{signal:ctrl.signal,cache:'no-store'});
    if(!response.ok){const failure=await response.json() as {error?:string};throw Error(failure.error||'結果を取得できませんでした');}
    const data=await response.json() as RaceResult;
    if(ctrl.signal.aborted)return;
    if(data.raceId!==race.id)throw Error('指定レースと結果が一致しません');
    setResult(data);onResult(data);setError('');setLoading(false);
    if(data.status==='pending')timer=setTimeout(load,60000);
   }catch(e){if(!ctrl.signal.aborted){setLoading(false);setError(e instanceof Error?e.message:'結果を取得できませんでした');timer=setTimeout(load,120000);}}
  }
  void load();return()=>{ctrl.abort();clearTimeout(timer);};
 },[race.id,refresh,onResult]);
 const current=result?.raceId===race.id?result:null;
 return <section className="race-result-panel" aria-label="レース結果と印の比較"><div className="line-heading"><h3>レース結果 <span>{current?.status==='confirmed'?'確定':current?.status==='cancelled'?'中止・不成立':'確認中'}</span></h3><button className="outline-button" onClick={()=>setRefresh(n=>n+1)} disabled={loading}>結果を再取得</button></div>
 {loading&&<p role="status">公開結果を取得しています…</p>}
 {error&&<p role="status">結果を取得できませんでした：{error}。時間を置いて再取得します。</p>}
 {current?.status==='pending'&&<p role="status">結果はまだ公開・確定されていません。この画面を開いている間は1分ごとに確認します。</p>}
 {current?.status==='cancelled'&&<p>公開元で中止・不成立となっています。</p>}
 {current?.status==='confirmed'&&<><div className="result-payout"><strong>3連単</strong>{current.trifecta.length?current.trifecta.map(p=><span key={p.combination}><b>{p.combination}</b>　{p.yen.toLocaleString()}円<small>（100円あたり）</small></span>):<span>払戻未確認</span>}</div>
 <p className="marks-foot">印の条件：{basisLabel??resultFilterLabel({grade,sameClass},race)}。各項目の印と実際の着順を比較できます。</p>
 <div className="table-wrap"><table><thead><tr><th>確定着順</th><th>選手</th>{axes.map(a=><th key={a.id}>{a.name}</th>)}</tr></thead><tbody>{current.finishes.map(f=><tr key={f.car}><td><strong>{f.rank===null?f.status:`${f.rank}着`}</strong></td><td><div className="rider-cell"><span className={'car car-'+f.car}>{f.car}</span><strong>{f.name}</strong></div></td>{axes.map(a=><td key={a.id}><span className="rider-mark">{a.rows.find(r=>r.entry.car===f.car)?.mark||'—'}</span></td>)}</tr>)}</tbody></table></div>
 <p className="marks-foot">印は指定レースの前日までの収録実績から計算します。この結果を印の計算に混ぜることはありません。表示中の条件による再計算で、発走前に保存した印ではありません。</p></>}
 {current&&<p className="marks-foot"><a href={current.source} target="_blank" rel="noreferrer">結果の出典：Kドリームス ↗</a> · 取得 {new Date(current.fetchedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})}（日本時間）</p>}
 </section>;
}

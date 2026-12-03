'use client';
import {useEffect,useMemo,useState} from 'react';
import {AXIS_CATALOG} from '@/lib/axis-catalog';
import {raceHitLabel} from '@/lib/race-purchase-status';
import {REFERENCE_EVIDENCE_MODEL} from '@/lib/reference-odds-band';
import CombinedOddsPanel from '@/components/combined-odds-panel';
import {combinedOdds} from '@/lib/combined-odds';
import {matchingResultTickets,type RaceResult} from '@/lib/race-result';
import {sameOddsRoster,type RaceOdds} from '@/lib/race-odds';
import type {Entry,Race} from '@/lib/bank';
import MeetingPerformancePanel from '@/components/meeting-performance-panel';
import type {UnifiedReference} from '@/lib/independent-reference';
import type {SourceId} from '@/lib/independent-reference';
import type {ConditionId} from '@/lib/unified-reference';
import {mergeReference,type Ticket} from '@/lib/reference-tickets';
import Top3PlacementPanel from '@/components/top3-placement-panel';
import ReferenceEvidenceStatus from '@/components/reference-evidence-status';
import {selectReferenceScenarios} from '@/lib/reference-scenarios';
import {applyLaboqMode,LABOQ_MODES,laboqModeLabel,type LaboqMode,type LaboqReference,type LaboqPurchaseStatus} from '@/lib/laboq-reference';
import {laboqPurchaseSnapshot} from '@/lib/laboq-settlement';

const usage=(car:number,tickets:Ticket[])=>{const upper=tickets.some(t=>t[0]===car||t[1]===car),third=tickets.some(t=>t[2]===car);return upper?third?'1・2着／3着候補':'1・2着候補':third?'3着候補':'未採用';};
const pct=(hits:number,n:number)=>n?`${(100*hits/n).toFixed(1)}%`:'—';
export default function UnifiedReferencePanel({baselineReference,result,race,raceId,entries,start,raceResult,market,lineLoading,onConditionChange,onSourceChange,onPurchaseStatus,mode,onModeChange,unit,onUnitChange}:{baselineReference:UnifiedReference;mode:LaboqMode;onModeChange:(mode:LaboqMode)=>void;unit:string;onUnitChange:(value:string)=>void;onPurchaseStatus?:(value:LaboqPurchaseStatus)=>void;onSourceChange?:(id:SourceId)=>void;onConditionChange?:(id:ConditionId)=>void;result:LaboqReference;race:Race;raceId:string;entries:Entry[];start:string;raceResult:RaceResult|null;market:RaceOdds|null;lineLoading:boolean}){
 const prices=sameOddsRoster(market,raceId,entries)?market:null;
 const [supplementContext,setSupplementContext]=useState<string|null>(null);
 const [additionalSelection,setAdditionalSelection]=useState<{context:string;ids:string[]}|null>(null);
 const contextKey=JSON.stringify([raceId,start,mode,result.conditionId,result.sourceId,result.reference.patterns.map(p=>[p.id,p.tickets]),result.top3Support.patterns.map(p=>p.tickets)]);
 const additionalIds=additionalSelection?.context===contextKey?additionalSelection.ids:[];
 const basic=selectReferenceScenarios(result.reference.patterns,additionalIds);
 const includeSupplement=!lineLoading&&result.top3Support.added>0&&supplementContext===contextKey;
 const patterns=includeSupplement?[...basic.patterns,...result.top3Support.patterns]:basic.patterns;
 const tickets=includeSupplement?mergeReference(patterns):basic.tickets;
 const additional=result.reference.patterns.filter(p=>result.scenarios.additionalIds.includes(p.id));
 function chooseAdditional(id:string,checked:boolean){setAdditionalSelection({context:contextKey,ids:checked?[...additionalIds,id]:additionalIds.filter(x=>x!==id)});}
 const aggregate=combinedOdds(tickets,prices?.odds??{},Number(unit));
 const standardPrimary=mode==='baseline'&&result.conditionId==='none'&&result.sourceId==='all'&&!additionalIds.length&&!includeSupplement;
 const purchaseSnapshot=laboqPurchaseSnapshot({raceId,start,entries,tickets,market:prices,raceResult,pending:lineLoading,basis:standardPrimary?'primary':'selection',unit:Number(unit),sClass:{race,model:result.version,standard:standardPrimary}},{mode,conditionId:result.conditionId,sourceId:result.sourceId,unit});
 const comparison=useMemo(()=>LABOQ_MODES.map(config=>{
  const view=applyLaboqMode(baselineReference,config.id);
  const snapshot=laboqPurchaseSnapshot({raceId,start,entries,tickets:view.tickets,market:prices,raceResult,pending:lineLoading,basis:'selection',unit:Number(unit),sClass:{race,model:view.version,standard:false}},{mode:config.id,conditionId:view.conditionId,sourceId:view.sourceId,unit});
  const settled=snapshot.settlement,returned=(settled.payout??0)+(settled.refund??0);
  return {...config,snapshot,roi:settled.net!==null&&settled.stake!==null&&settled.stake>0?100*returned/settled.stake:null};
 }),[baselineReference,raceId,start,entries,prices,raceResult,lineLoading,unit,race]);
 const yen=(value:number|null)=>value===null?'—':`${value.toLocaleString('ja-JP')}円`;
 const purchaseStatusJSON=JSON.stringify(purchaseSnapshot);
 useEffect(()=>{onPurchaseStatus?.(JSON.parse(purchaseStatusJSON) as LaboqPurchaseStatus);},[onPurchaseStatus,purchaseStatusJSON]);
 const hitStatus=purchaseSnapshot.hit!;
 const hits=hitStatus.tickets;
 const settled=hitStatus.status==='hit'||hitStatus.status==='miss';
 const decisions=settled&&raceResult?matchingResultTickets(raceResult,raceId,raceResult.trifecta.length?raceResult.trifecta.map(p=>p.combination.split('-').map(Number)):[raceResult.finishes.filter(f=>f.rank!==null&&f.rank<=3).sort((a,b)=>a.rank!-b.rank!).map(f=>f.car)]):[];
 function download(){
  const rows=[['レースID','ロジック','集計開始','券種','1着','2着','3着','項目ごとの主判断条件','採用理由','自信度の評価状況','オッズ（倍）','オッズ更新時刻','オッズ取得時刻','確定オッズ','集合の合成オッズ（理論値）','1点あたり試算金額（円）','集合の総投資（円）','1組的中時の最小払戻（円）','1組的中時の最大払戻（円）','入着補完の合算','中心案点数','入着補完の追加点数','追加展開の選択','追加展開の合算点数','資料状況','買い目方式'],...tickets.map(t=>[raceId,result.version,start,'3連単',...t,result.choices.map(c=>`${c.name}:${c.label}`).join(' / '),patterns.filter(p=>p.tickets.some(x=>x.join('-')===t.join('-'))).map(p=>p.reason).join(' / '),'未評価（数値採点は廃止）',prices?.odds[t.join('-')]??'',prices?.observedAt??'',prices?.fetchedAt??'',prices?prices.confirmed?'はい':'未確認':'未取得',aggregate.synthetic??'',aggregate.unitValid?Number(unit):'',aggregate.total??'',aggregate.equal?.minPayout??'',aggregate.equal?.maxPayout??'',includeSupplement?'はい':'いいえ',result.tickets.length,includeSupplement?tickets.length-basic.tickets.length:0,additionalIds.join(' / '),basic.tickets.length-result.tickets.length,result.reference.evidenceStatus.axes.map(a=>`${a.name}:印付き${a.marked}人・${a.minimumStarts??'—'}〜${a.maximumStarts??'—'}走・未評価${a.missing.join('・')||'なし'}`).join(' / '),laboqModeLabel(mode)])];
  const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(c=>'"'+String(c).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`laboq_${raceId}_${mode}_unified_reference.csv`;a.click();URL.revokeObjectURL(url);
 }
 return <section className="reference-panel unified-panel" aria-label="統合判断の参考買い目">
  <div className="reference-heading"><div><span className="new-tag">UNIFIED REFERENCE</span><h3>統合判断の参考買い目</h3></div><span className="pill">3連単 · 重複除外 {tickets.length}点</span></div>
  <fieldset className="laboq-mode-control"><legend>買い目の方式</legend><div className="laboq-mode-options" role="radiogroup" aria-label="買い目の方式">{LABOQ_MODES.map(m=><button key={m.id} type="button" role="radio" aria-checked={mode===m.id} className={mode===m.id?'scope active':'scope'} onClick={()=>onModeChange(m.id)}>{m.label}</button>)}</div><p>{LABOQ_MODES.find(m=>m.id===mode)!.description}</p></fieldset>
  {mode!=='baseline'&&<p className="marks-foot">元の中心案の1・2着折り返しだけを変換します。元の3着候補以外は追加しません。除外する1・2着ペア：{result.laboq.excludedTopTwoPairs.map(k=>k.replace('|','・')).join(' ／ ')||'なし'}。追加展開・入着補完にも同じ除外を適用します。{result.laboq.unconvertedPrimary.length>0&&'頭固定・片方向など変換元のない形は、新型の中心案に含めません。'}</p>}
  <details className="unified-details"><summary>従来型・新A+B型の点数・投資・回収率を比較する</summary>
   <p className="marks-foot">表示中の1レース・各方式の中心案だけを比較。1点{unit}円の同額購入で、追加展開は含みません。確定払戻・返還を含む回収率です。未確定・払戻未取得は「—」、0点は見送り。過去全体の検証成績ではありません。</p>
   <div className="table-wrap"><table><caption>同じ集計範囲・評価項目での方式比較</caption><thead><tr><th>方式</th><th>点数</th><th>投資</th><th>払戻・返還</th><th>差引</th><th>回収率</th><th>照合</th></tr></thead><tbody>{comparison.map(c=><tr key={c.id}><td><button type="button" className={mode===c.id?'scope active':'scope'} aria-pressed={mode===c.id} onClick={()=>onModeChange(c.id)}>{c.label}</button></td><td>{c.snapshot.points}点</td><td>{yen(c.snapshot.settlement.stake)}</td><td>{c.snapshot.settlement.net===null?'—':yen((c.snapshot.settlement.payout??0)+(c.snapshot.settlement.refund??0))}</td><td>{yen(c.snapshot.settlement.net)}</td><td>{c.roi===null?'—':`${c.roi.toFixed(1)}%`}</td><td>{c.snapshot.points===0?'見送り':raceHitLabel(c.snapshot.hit!)}</td></tr>)}</tbody></table></div>
  </details>
  <MeetingPerformancePanel race={race} enabled={!lineLoading&&standardPrimary&&start==='2025-01-01'&&result.version==='INDEPENDENT_REFERENCE_V2_3'}/>
  <div className={`ticket-result-summary result-${hitStatus.status}`} role="status" aria-live="polite">
   <strong>{!lineLoading&&!tickets.length?'0点・見送り':raceHitLabel(hitStatus)}</strong>
   {settled&&<span>確定決着：<b>{decisions.join(' ／ ')}</b></span>}
   {hits.length>0&&<span>的中買い目：<b>{hits.join(' ／ ')}</b></span>}
   {settled?<small>表示中の{standardPrimary?'中心案':'採用買い目'} {tickets.length}点と照合</small>:<small>{lineLoading?'買い目を確認中です。':hitStatus.status==='cancelled'?'公開元で中止・不成立となっています。':'結果を確認でき次第、照合します。'}</small>}
  </div>
  <div className="laboq-settlement" aria-label="選択方式の確定収支"><strong>{laboqModeLabel(mode)}・表示中の買い目の収支</strong><span>{purchaseSnapshot.settlement.message}</span><span>購入額 {purchaseSnapshot.settlement.stake===null?'—':`${purchaseSnapshot.settlement.stake.toLocaleString('ja-JP')}円`}</span><span>払戻・返還 {purchaseSnapshot.settlement.net===null?'—':`${((purchaseSnapshot.settlement.payout??0)+(purchaseSnapshot.settlement.refund??0)).toLocaleString('ja-JP')}円`}</span><span>差引収支 {purchaseSnapshot.settlement.net===null?'—':`${purchaseSnapshot.settlement.net>0?'+':''}${purchaseSnapshot.settlement.net.toLocaleString('ja-JP')}円`}</span><small>取得した確定結果による同額購入の試算。未確定・未確認は損失に含めません。</small></div>
  <p className="reference-status">{start}から対象レース前日までの実績を使用。新項目を含む12項目を同格の評価項目として、指定した集計範囲から組み立てます。</p>
  {onConditionChange&&<label className="unified-condition-select">統合買い目の集計範囲<select aria-label="統合買い目の集計範囲" value={result.conditionId} onChange={e=>onConditionChange(e.target.value as ConditionId)}>{result.conditions.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select><small>初期値は限定なし。級区分・グレードを自動で限定しません。</small></label>}
  {onSourceChange&&<label className="unified-condition-select">買い目の評価項目<select aria-label="買い目の評価項目" value={result.sourceId} onChange={e=>onSourceChange(e.target.value as SourceId)}><option value="all">全12項目を統合</option>{AXIS_CATALOG.map(a=><option key={a.id} value={a.id}>{a.name}だけで構成</option>)}</select><small>項目単独では、他項目の評価を理由にその項目の印を落としません。</small></label>}
  <div className="unified-basis">{result.choices.map(c=><span key={c.id}>{c.name}<strong>{c.label}</strong></span>)}</div>
  {lineLoading&&<p role="status">ライン取得後に役割の印と統合判断を更新します。</p>}
  <ReferenceEvidenceStatus status={result.reference.evidenceStatus}/>
  <p className="reference-status">{laboqModeLabel(mode)}の中心案 {result.tickets.length}点。{mode==='baseline'?'既存の折り返し・複合案を維持し、同項目別頭案ではほかの頭候補も3着へ残します。':'元のペアと3着候補を配置変更し、除外・重複除外後の組番から点数を再計算します。'}ライン連動・逆転・配置補完は追加展開として分け、自動では合算しません。{additionalIds.length?`追加展開 ${additionalIds.length}案を合算中。`:''}点数の固定上限はありません。</p>
  {additional.length>0&&<details className="reference-combined"><summary>追加展開を確認・合算する（全追加で重複除外＋{result.scenarios.additionalPoints}点）</summary>
   <p className="marks-foot">形ごとに選ぶと、買い目・総点数・合成オッズ・試算金額・CSV・結果照合が同じ集合に更新されます。選択方式の中心案に合算します。</p>
   {additional.map(p=><div key={p.id}>
    <label className="top3-toggle"><input type="checkbox" checked={additionalIds.includes(p.id)} disabled={lineLoading} onChange={e=>chooseAdditional(p.id,e.target.checked)}/><span><small>{p.category} · {p.points}点（形の中の点数）</small><strong>{p.title}</strong><small>{p.fields.map(f=>f.join('・')).join(' − ')}</small>{matchingResultTickets(raceResult,raceId,p.tickets).length>0&&<small className="reference-hit-badge">決着を含む · {additionalIds.includes(p.id)?'合算中':'未合算'}</small>}</span></label><p className="marks-foot">{p.reason}</p>
   </div>)}
  </details>}
  {!result.version.startsWith('NINE_RIDER_REFERENCE_')&&<Top3PlacementPanel support={result.top3Support} included={includeSupplement} onToggle={value=>setSupplementContext(value?contextKey:null)} loading={lineLoading} odds={prices?.odds??{}}/>}
  {tickets.length?<article id="current-race-tickets" className={'unified-output'+(hits.length?' hit-reference':'')}>
   {mode==='baseline'&&result.version.startsWith('NINE_RIDER_REFERENCE_')&&<p className="marks-description" role="status">9車専用・暫定参考予想：ライン筋・別線頭を中心案に表示。1・3着の間へ別線が割り込むクロスは「追加展開」から確認できます。購入推奨の条件は未設定です。</p>}
   <div className="unified-output-heading"><strong>{laboqModeLabel(mode)}の買い目（{additionalIds.length||includeSupplement?'追加展開を含む':'中心案'}） · {tickets.length}点</strong>{hits.length>0&&<span className="reference-hit-badge">的中：{hits.join(' ／ ')}</span>}<button className="outline-button" onClick={download}>{laboqModeLabel(mode)} CSV</button></div>
   <CombinedOddsPanel tickets={tickets} odds={prices?.odds??{}} unit={unit} onUnitChange={onUnitChange} entries={entries} recommendationPending={lineLoading} showReferenceEvidence={standardPrimary&&start==='2025-01-01'&&result.version===REFERENCE_EVIDENCE_MODEL}/>
   <div className="unified-formations">{patterns.map(p=><div className={matchingResultTickets(raceResult,raceId,p.tickets).length?'unified-formation hit-reference':'unified-formation'} key={p.id}>
    <div><small>{p.category}</small><strong>{p.title}</strong><span>{p.points}点</span></div>
    <div className="formation-fields" aria-label={`${p.title}のフォーメーション`}>{p.fields.map((field,i)=><div key={i}><small>{i+1}着</small><b>{field.join('・')}</b></div>)}</div>
    <CombinedOddsPanel tickets={p.tickets} odds={prices?.odds??{}} compact/>
    <details><summary>この形を採用した理由</summary><p>{p.reason}</p></details>
   </div>)}</div>
   <p className="marks-foot">形をまたぐ重複は総点数から除外しています。列を合併して余分な組番を作ることはありません。</p>
   <details className="unified-tickets"><summary>全{tickets.length}組番・オッズを見る</summary><p className="marks-foot">{prices?`オッズ取得：${new Date(prices.fetchedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})}（日本時間）／${prices.confirmed?'確定オッズ':'取得時点'}`:'オッズ取得待ち。未取得は「—」表示。'}</p><div className="table-wrap"><table><thead><tr><th>組番</th><th>オッズ（倍）</th><th>結果照合</th></tr></thead><tbody>{tickets.map(t=>{const key=t.join('-');return <tr key={key} className={hits.includes(key)?'hit-reference':''}><td><strong>{key}</strong></td><td>{prices?.odds[key]?.toLocaleString('ja-JP',{minimumFractionDigits:1,maximumFractionDigits:1})??'—'}</td><td>{hits.includes(key)?'的中':'—'}</td></tr>;})}</tbody></table></div></details>
  </article>:<p role="status">{mode!=='baseline'?'0点・見送り。元の折り返しと3着候補から、除外条件を満たす買い目がありません。':'nine' in result?result.nine.reason:additional.length?'中心案はありません。追加展開は上の一覧から確認・合算できます。':'現在の資料から組める参考買い目はありません。'}</p>}

  <details className="unified-details"><summary>条件ごとの印・出走数・判断が変わった理由を見る</summary>
   <h4>指定した集計範囲と各項目の扱い</h4>
   <p className="marks-foot">今回の配置補完（重複除外の追加分）：ライン筋の2着 {result.calibration.counts.lineSplit}組 ／ 同グレードのライン {result.calibration.counts.gradeLine}組 ／ 条件をまたぐ3着 {result.calibration.counts.third}組。採用理由は各形の詳細で確認できます。</p>
   {result.choices.map(c=><div className="unified-choice" key={c.id}><strong>{c.name}：{c.label}</strong><p>{c.reason}</p>{c.effects.map(e=><p key={`${e.car}-${e.metric}`}>{e.car}番の{e.name}が同グレードで{e.direction}。同グレード{e.starts}走と、それ以外{e.otherStarts}走を比較。</p>)}<div className="unified-checks">{c.checks.map(check=><span key={check.id}>{check.label}：上位{check.upperCars.join('・')||'なし'}／上位の最少{check.minimumUpperStarts}走{check.used?'【主判断】':''}</span>)}</div></div>)}
   <p className="marks-foot">条件別の印は比較資料として残します。出走数や項目の一致を理由に、指定していない級区分・グレードへ主判断を自動で移しません。項目のどれかだけを参考へ格下げする固定の優先順位も使いません。</p>
   {result.conditions.map(c=><details className="unified-condition" key={c.id}><summary>{c.label}：1・2着候補 {c.reference.heads.join('・')||'資料不足'}</summary>
    <div className="table-wrap"><table><caption>{c.label}の印・実出走数と統合後の扱い</caption><thead><tr><th>選手</th>{c.axes.map(a=><th key={a.id}>{a.name}</th>)}<th>従来型の条件単独 → 選択方式</th><th>印の違い</th></tr></thead><tbody>{entries.filter(e=>!e.absent).map(e=><tr key={e.car}><td><span className={'car mini car-'+e.car}>{e.car}</span>{e.name}</td>{c.axes.map(a=>{const r=a.rows.find(r=>r.entry.car===e.car);return <td key={a.id}><strong>{r?.mark??'—'}</strong><small>{r?.starts??0}走</small><small>1・2着 {r?pct(r.first+r.second,r.starts):'—'}</small><small>2・3着 {r?pct(r.second+r.third,r.starts):'—'}</small></td>;})}<td>{usage(e.car,c.reference.patterns.flatMap(p=>p.tickets))} → <strong>{usage(e.car,tickets)}</strong></td><td>{c.axes.map(a=>{const original=a.rows.find(r=>r.entry.car===e.car)?.mark??'—',integrated=result.axes.find(x=>x.id===a.id)?.rows.find(r=>r.entry.car===e.car)?.mark??'—';return original!==integrated?<small key={a.id}>{a.name} {original} → {integrated}（{result.choices.find(x=>x.id===a.id)?.label}を主判断）</small>:null;})}{usage(e.car,c.reference.patterns.flatMap(p=>p.tickets))!==usage(e.car,tickets)&&<small>統合で採用した形：{patterns.filter(p=>p.tickets.some(t=>t.includes(e.car))).map(p=>p.title).join(' ／ ')||'中心案または選択した追加展開に含まれていません'}</small>}</td></tr>)}</tbody></table></div>
   </details>)}
   <p className="marks-foot">各条件の率・印は元の実績のままです。同じ過去レースを条件間で加算せず、◎の数や2条件・3条件の多数決でも順位を決めません。未評価は悪い評価と区別します。</p>
  </details>
  <p className="reference-foot">印の算出と実績集計は共通です。選択方式が印の着順への使い方を変えます。点数増を伴い、未知期間での再現性・収益性は未確認。結果とオッズは生成には使用しません。</p>
 </section>;
}

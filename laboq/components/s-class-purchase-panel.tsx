'use client';
import {useEffect,useState} from 'react';
import {purchaseRuleInfo,currentSClassDecision,sClassDecisionLabel,type SClassDecision} from '@/lib/s-class-purchase';

export default function SClassPurchasePanel({decision:stored,raceLabel}:{decision?:SClassDecision;raceLabel?:string}){
 const [,tick]=useState(0),live=stored?.status==='candidate'||stored?.status==='skip';
 useEffect(()=>{if(!live)return;const timer=setInterval(()=>tick(n=>n+1),1000);return()=>clearInterval(timer);},[live]);
 const decision=stored?currentSClassDecision(stored):undefined;
 if(!decision||decision.status==='out-of-scope')return null;
 const rule=purchaseRuleInfo(decision.ruleId);
 return <article className={`purchase-decision-hero s-class-decision s-class-${decision.status}`} aria-label="購入判定">
  <div className="purchase-hero-heading"><div><span className="purchase-hero-label">購入判定{raceLabel?` ／ ${raceLabel}`:''}</span><h3>{sClassDecisionLabel(decision).replace(/^(S級|チャレンジ) /,'')}</h3></div><span className="pill">{rule.label}・暫定ルール</span></div>
  <div className="purchase-hero-metrics"><span>現在の合成倍率<strong>{decision.synthetic===null?'確認待ち':`${decision.synthetic.toFixed(4)}倍`}</strong></span><span>購入基準<strong>{rule.minimum}倍以上</strong></span><span>中心案<strong>{decision.points}点</strong></span></div>
  <p className="purchase-hero-reason" role="status">{decision.reason}</p>
  <div className="purchase-hero-footer"><span>{rule.scope} ／ 中心案全点を同額 ／ 上限なし</span>{decision.points>0&&<a className="purchase-ticket-link" href="#current-race-tickets">買い目を見る ↓</a>}</div>
  <details><summary>この条件の検証結果</summary><p>{rule.evidence}利益の再現性を確定したルールではなく、購入直前価格による未知期間の検証は未実施です。</p><p>印・元の買い目を変更せず、レース全体の購入候補／見送りだけを判定します。的中表示とは別の判断です。</p></details>
 </article>;
}

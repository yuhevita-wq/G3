'use client';
import {useMemo,useState} from 'react';
import {kellyForOffers,type benterOffers} from '@/lib/benter';
import {BET_LABELS,type SevenMarkets} from '@/lib/seven-markets';
export default function BenterKellyPanel({offer,book}:{offer:ReturnType<typeof benterOffers>;book:SevenMarkets}){
 const [enabled,setEnabled]=useState(false),[capital,setCapital]=useState('100000');
 const kelly=useMemo(()=>enabled?kellyForOffers(offer,book,1/3):null,[enabled,offer,book]);
 const bankroll=Number(capital),valid=Number.isFinite(bankroll)&&bankroll>=100&&bankroll<=1e9,rows=kelly?.converged&&valid?kelly.rows.map(r=>({...r,yen:100*Math.floor(r.fraction*bankroll/100)})).filter(r=>r.yen>0):[],total=rows.reduce((s,r)=>s+r.yen,0);
 return <section className="filter-card"><h2>論文の分数Kelly・仮想配分</h2><p>複数券種の重なりとワイドの同時的中を含め、期待対数成長率を最大にする配分の1/3を参考表示します。各車券に単一Kelly式を別々に当てはめて足す方法は使いません。</p><p className="filter-hint">売上総額が未取得のため、オッズを自分の投資が動かさないという仮定です。上の100円参考記録とは別で、自動投票も行いません。</p><button className="outline-button" onClick={()=>setEnabled(true)} disabled={enabled}>分数Kellyの参考配分を計算</button>{enabled&&<><label className="field-label" htmlFor="benter-capital">仮想資金（円）</label><input id="benter-capital" type="number" min="100" max="1000000000" step="100" value={capital} onChange={e=>setCapital(e.target.value)}/>{!valid&&<p>100〜1,000,000,000円で入力してください。</p>}{!kelly?<p>統合確率を計算できないため、配分は未算出です。上の参考買い目は確認できます。</p>:!kelly.converged?<p>数値最適化が収束しなかったため、最適配分としては表示しません。参考買い目の表示は継続します。</p>:<><p>1/3 Kelly総配分 {(100*kelly.totalFraction).toFixed(2)}% ／ 100円単位で切り捨てた参考投資 {total.toLocaleString()}円。{!rows.length?'100円以上の配分になる候補はありません。参考組番の表示は続けます。':''}</p><div className="table-wrap"><table><thead><tr><th>券種</th><th>組番</th><th>資金に対する割合</th><th>参考額</th></tr></thead><tbody>{rows.map(r=><tr key={r.kind+':'+r.key}><td>{BET_LABELS[r.kind]}</td><td>{r.key}</td><td>{(100*r.fraction).toFixed(3)}%</td><td>{r.yen.toLocaleString()}円</td></tr>)}</tbody></table></div><small>価格一定のモデル上の参考配分です。実行可能な購入価値や将来収益を証明するものではありません。</small></>}</>}
 </section>;
}

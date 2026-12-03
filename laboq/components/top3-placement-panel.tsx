'use client';
import CombinedOddsPanel from '@/components/combined-odds-panel';
import type {UnifiedReference} from '@/lib/independent-reference';

export default function Top3PlacementPanel({support,included,onToggle,loading,odds}:{support:UnifiedReference['top3Support'];included:boolean;onToggle:(value:boolean)=>void;loading:boolean;odds:Record<string,number>}){
 return <section className="top3-panel" aria-label="3着以内率からの入着補完">
  <div className="top3-heading"><div><span className="label-mini">入着候補と着順の役割を分けて確認</span><h4>3着以内率からの入着補完</h4></div><span className="pill">追加 {support.added}点</span></div>
  <p>◎○・▲△は従来のままです。この別案は同種別・同役割の観測から作った補完です。一方で印がない選手を3着以内率で確認し、他方の印とライン隣接がある場合に提示します。基本の4項目の扱いは変えません。</p>
  {support.added>0?<>
   <label className="top3-toggle"><input type="checkbox" checked={included} disabled={loading} onChange={e=>onToggle(e.target.checked)}/><span>入着補完の別展開を統合する<strong>{included?'合算中':'未合算'} · 基本案との重複除外で追加{support.added}点</strong></span></label>
   <p className="marks-foot">切り替えると、上の総点数表示と下の買い目・合成オッズ・試算金額・CSV・的中表示が同じ集合で更新されます。合算すると投資額も増えます。回収率は未検証です。</p>
   <details><summary>補完候補と配置を見る（1着 {support.counts.first}点・2着 {support.counts.second}点・3着 {support.counts.third}点）</summary>
    <div className="top3-patterns">{support.patterns.map(p=><article key={p.id}><strong>{p.title}</strong><div className="formation-fields">{p.fields.map((field,i)=><div key={i}><small>{i+1}着</small><b>{field.join('・')}</b></div>)}</div><span>{p.points}点</span><CombinedOddsPanel tickets={p.tickets} odds={odds} compact/><p>{p.reason}</p></article>)}</div>
   </details>
  </>:<p className="marks-foot">{loading?'並びの取得後に配置を確認します。':'追加できる別展開はありません。条件不足の候補は保留し、すでに基本買い目に含まれる組番は重ねて追加しません。'}</p>}
  {support.candidates.length>0&&<details><summary>3着以内率の候補・出走数・採否の根拠</summary><div className="table-wrap"><table><thead><tr><th>候補</th><th>評価項目</th><th>3着以内</th><th>上位2人</th><th>配置の根拠</th></tr></thead><tbody>{support.candidates.map(c=><tr key={`${c.axisId}-${c.car}`}><td><span className={`car mini car-${c.car}`}>{c.car}</span>{c.name}</td><td>{c.axisName}</td><td><strong>{c.top3Rate.toFixed(1)}%</strong><small>{c.top3Hits}回 / {c.starts}走</small></td><td>{c.pair.join('・')}番</td><td>{c.reason}{c.eligible&&<small>{c.supportNames.join('・')}の印 ／ {c.neighbors.join('・')}番と隣接</small>}</td></tr>)}</tbody></table></div></details>}
  <p className="marks-foot">ここでの率は過去の実績です。補完候補を3着だけに固定せず、上位2人と組む場合の各着順を分けています。通常の印を増やしたり、付け替えたりはしません。</p>
 </section>;
}

import {vehicleOutcome} from '@/lib/vehicle-outcomes';
import {BET_LABELS,type SevenResult} from '@/lib/seven-markets';
import {groupOfferRows} from '@/lib/offer-display';
import type {BenterRow} from '@/lib/benter';
import type {TheoreticalRow} from '@/lib/theoretical-offers';
const yen=(n:number|null)=>n===null?'未算出':n.toLocaleString('ja-JP',{maximumFractionDigits:1})+'円';
const percent=(n:number|null)=>n===null?'未算出':(100*n).toFixed(2)+'%';
export default function OfferTicketGroups({rows,idPrefix,result=null,raceId=''}:{rows:readonly TheoreticalRow[];idPrefix:string;result?:SevenResult|null;raceId?:string}){
 const groups=groupOfferRows(rows);
 if(!groups.length)return null;
 return <div className="offer-ticket-groups"><nav className="offer-market-nav" aria-label="券種別の買い目へ移動">{groups.map(g=><a className="outline-button" key={g.kind} href={'#'+idPrefix+'-'+g.kind}>{BET_LABELS[g.kind]} <span>{g.points}点</span></a>)}</nav>
 {groups.map(g=><section key={g.kind} className="offer-market-group" aria-labelledby={idPrefix+'-'+g.kind}><div className="offer-market-heading"><h3 id={idPrefix+'-'+g.kind}>{BET_LABELS[g.kind]}<span className="pill">{g.points}点</span></h3><p>各100円・計{yen(g.stake)} ／ 理論利益 <strong>{yen(g.profit)}</strong></p></div><div className="offer-ticket-grid">{g.rows.map(row=>{const outcome=vehicleOutcome(row.kind,row.key,result,raceId),benter=row as TheoreticalRow&Partial<BenterRow>;return <article className="offer-ticket-card" key={row.key} aria-label={BET_LABELS[g.kind]+' '+row.key}><div className="offer-ticket-heading"><strong className="offer-combination">{row.key}</strong><span>{row.quote?`${row.quote.low.toFixed(1)}${row.quote.high!==row.quote.low?'〜'+row.quote.high.toFixed(1):''}倍`:'オッズ未取得'}</span></div><p className={'vehicle-outcome '+outcome.status}><strong>{outcome.label}</strong>{outcome.paid!==null&&<span>払戻 {yen(outcome.paid)}／100円</span>}</p><dl><div><dt>理論利益／100円</dt><dd>{yen(row.profitLow)}</dd></div><div><dt>評価モデルの的中確率</dt><dd>{percent(row.probability)}</dd></div><div><dt>理論回収率</dt><dd>{percent(row.returnLow)}</dd></div>{'marketProbability' in row&&<><div><dt>独自確率</dt><dd>{percent(benter.fundamentalProbability??null)}</dd></div><div><dt>市場確率（3連単由来）</dt><dd>{percent(benter.marketProbability??null)}</dd></div></>}</dl><details><summary>ハルキュー買い目からの変換</summary><p>{row.families.join('／')}</p><small>{row.meanings.join('。')}</small></details></article>;})}</div></section>)}
 </div>;
}

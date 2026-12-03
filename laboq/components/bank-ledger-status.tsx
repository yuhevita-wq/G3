import type {BankLedgerStatus as Status} from '@/lib/bank-ledger-gate';

export default function BankLedgerStatus({status,enabled=true}:{status:Status;enabled?:boolean}){
 const marked=status.rows.filter(r=>r.rawMark!=='—');
 return <details className="reference-combined bank-ledger-status" open>
  <summary>同バンク印の予想への採否</summary>
  <p>同じ選手×{status.track}の台帳記録が、対象レースの前日までにある場合だけ同バンクの印を予想入力に使います。元の印は観測用に残し、空いた印を他選手へ付け直すことはしません。</p>
  {!enabled&&<p>今回の評価項目では同バンクを選択していないため、同バンク印は使用していません。</p>}
  {marked.length?<div className="table-wrap"><table><thead><tr><th>選手</th><th>元の同バンク印</th><th>前日までの台帳記録</th><th>予想入力</th></tr></thead><tbody>{marked.map(r=><tr key={r.key}><td>{r.car}番 {r.name}</td><td><b>{r.rawMark}</b> ／ {r.starts}走</td><td>{r.registered?`${r.firstObserved}から記録あり`:'記録なし'}</td><td>{!enabled?'評価項目の選択で未使用':r.used?'採用':`未使用：${r.reason}`}</td></tr>)}</tbody></table></div>:<p>今回の条件で同バンクの印が付いた選手はいません。</p>}
 </details>;
}

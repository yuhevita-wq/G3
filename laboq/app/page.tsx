'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import RaceMarksOverview from '@/components/haruq-marks-overview';
import LinePanel,{type LineState} from '@/components/line-panel';
import LearnedRacePanel from '@/components/learned-race-panel';
import {WideWorkspace} from '@/components/wide-workspace';
import {WideProvider,useWideStatus} from '@/components/wide-state';
import {buildHaruqTheory,haruqStatistics,HARUQ_THEORY_ORIGIN} from '@/lib/haruq-theory';
import {resolvedRaceType} from '@/lib/haruq-current/lib/race-type';
import {dateFromId,validDate,type Race,type Entry,type History} from '@/lib/bank';
import {ArrowUpRight,CalendarDays,Check,ChevronRight,Database,Download,Info,LoaderCircle,MapPin,RefreshCw,Search} from 'lucide-react';
type Catalog={tracks:string[];types:string[];riders:{id:number;rider_key:string;player_name:string}[];dates:string[];summary:{races:number;riders:number;starts:number}};
type Loaded={entry:Entry;history:History[];matched:boolean};
const percent=(v:number|null)=>v===null?'—':v.toFixed(1)+'%';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function getJSON<T>(url:string,signal?:AbortSignal):Promise<T>{const r=await fetch(url,{signal});if(!r.ok){let m='データを読み込めませんでした';try{const j=await r.json() as {error?:string};if(j.error)m=j.error;}catch{}throw Error(m);}return r.json() as Promise<T>;}
export default function Home(){return <WideProvider><RaceWorkspace/></WideProvider>;}
function RaceWorkspace(){
 const {tab,setTab,hitRaceKeys,missedRaceKeys,recommendedRaceKeys}=useWideStatus();
 const [catalog,setCatalog]=useState<Catalog|null>(null),[date,setDate]=useState(today),[races,setRaces]=useState<Race[]>([]),[track,setTrack]=useState(''),[selected,setSelected]=useState(''),[race,setRace]=useState<Race|null>(null),[loaded,setLoaded]=useState<Loaded[]>([]);
 const [statsAxis,setStatsAxis]=useState('track');
 const start=HARUQ_THEORY_ORIGIN.historyStart;
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[reload,setReload]=useState(0),[rawId,setRawId]=useState(''),[showHelp,setShowHelp]=useState(false);
 const [lineInfo,setLineInfo]=useState<LineState|null>(null);
 const pendingTarget=useRef<string|null>(null);
 const histories=useRef(new Map<number,History[]>());
 useEffect(()=>{getJSON<Catalog>('/data/catalog.json?v=12').then(setCatalog).catch(()=>setError('成績データを読み込めませんでした。再読み込みしてください。'));},[]);
 useEffect(()=>{if(!catalog)return;const ctrl=new AbortController();setBusy('開催レースを取得しています');setError('');setRaces([]);setRace(null);setLoaded([]);setSelected('');
 (async()=>{let rows:Race[]=[];if(catalog.dates.includes(date))rows=await getJSON<Race[]>(`/data/days/${date}.json?v=12`,ctrl.signal);else rows=(await getJSON<{races:Race[]}>(`/api/daily?date=${date}`,ctrl.signal)).races;
 if(ctrl.signal.aborted)return;setRaces(rows);const requested=pendingTarget.current;pendingTarget.current=null;const choice=rows.find(r=>r.id===requested)??rows[0];setTrack(choice?.track||'');setSelected(choice?.id||'');if(requested&&!rows.some(r=>r.id===requested))setError('指定レースはこの日の開催一覧に見つかりませんでした。');if(!rows.length)setError('この日付の男子レースは見つかりませんでした。公開前の場合は時間を置いて再取得してください。');setBusy('');})().catch(e=>{if(!ctrl.signal.aborted){setError(e.message);setBusy('');}});return()=>ctrl.abort();},[date,catalog,reload]);
 useEffect(()=>{if(!catalog||!selected||!races.some(r=>r.id===selected&&r.date===date))return;const ctrl=new AbortController();setBusy('出走選手の成績を計算しています');setError('');setRace(null);setLoaded([]);
 (async()=>{const meta=races.find(r=>r.id===selected);const r:Race=meta?.entries?meta:await getJSON<Race>(`/api/race?id=${selected}`,ctrl.signal);if(ctrl.signal.aborted)return;
 const keyMap=new Map(catalog.riders.map(x=>[x.rider_key,x.id]));
 const results=await Promise.all((r.entries||[]).map(async entry=>{const id=entry.id??keyMap.get(entry.key);if(id===undefined)return {entry,history:[],matched:false};let history=histories.current.get(id);if(!history){history=await getJSON<History[]>(`/data/riders/${id}.json?v=12`,ctrl.signal);histories.current.set(id,history!);}return {entry:{...entry,id},history:history!,matched:true};}));
 if(!results.length)throw Error('出走選手を取得できませんでした');if(ctrl.signal.aborted)return;setRace(r);setLoaded(results);setBusy('');
 })().catch(e=>{if(!ctrl.signal.aborted){setError(e.message);setBusy('');}});return()=>ctrl.abort();},[selected,catalog,races,date]);

 const contextualRace=useMemo(()=>race?{...race,lines:lineInfo?.id===race.id?lineInfo.lines:race.lines??null}:null,[race,lineInfo]);
 const venues=useMemo(()=>[...new Set(races.map(r=>r.track))],[races]);
 const hitRaces=new Set(hitRaceKeys.split(","));
 const missedRaces=new Set(missedRaceKeys.split(","));
 const recommendedRaces=new Set(recommendedRaceKeys.split(","));
 const venueRaces=useMemo(()=>races.filter(r=>r.track===track),[races,track]);
 const haruq=useMemo(()=>contextualRace&&catalog?buildHaruqTheory(loaded,contextualRace,catalog.tracks,catalog.types):null,[loaded,contextualRace,catalog]);
 const visibleAxes=haruq?.axes??[],activeAxis=visibleAxes.find(a=>a.id===statsAxis)??visibleAxes[0];
 const currentEntries=useMemo(()=>loaded.map(x=>x.entry),[loaded]);
 const rows=useMemo(()=>contextualRace&&catalog&&activeAxis?loaded.map(x=>({...x,stats:haruqStatistics(x.history,contextualRace,catalog.tracks,catalog.types,activeAxis.id,x.entry.car)})):[],[loaded,contextualRace,catalog,activeAxis]);
 function download(){if(!race||!visibleAxes.length)return;const data=[['レースID','予想理論','車番','選手',...visibleAxes.flatMap(a=>[a.name+' 印',a.name+' 出走',a.name+' 1着',a.name+' 2着',a.name+' 3着'])],...loaded.map(x=>[race.id,'ハルキュー現行75版',x.entry.car,x.entry.name,...visibleAxes.flatMap(a=>{const r=a.rows.find(r=>r.entry.car===x.entry.car);return[r?.mark??'—',r?.starts??0,r?.first??0,r?.second??0,r?.third??0];})])];const blob=new Blob(['\uFEFF'+data.map(r=>r.map(c=>'"'+String(c).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`haruq-theory_${race.id}.csv`;a.click();URL.revokeObjectURL(url);}
 function refreshRaces(){pendingTarget.current=selected||null;setReload(x=>x+1);}
 function changeDate(value:string){if(!value)return;pendingTarget.current=null;setDate(value);}
 function openId(){const id=rawId.match(/\d{16}/)?.[0];if(!id){setError('KドリームスのレースURL、または16桁のレースIDを入力してください。');return;}
 let day:string;try{day=dateFromId(id);if(!validDate(`${id.slice(2,6)}-${id.slice(6,8)}-${id.slice(8,10)}`))throw Error();}catch{setError('レースIDの日付・開催日目を確認してください');return;}
 if(day!==date){pendingTarget.current=id;setDate(day);}else{const hit=races.find(r=>r.id===id);if(!hit){setError('指定レースはこの日の開催一覧に見つかりませんでした。');return;}setError('');setTrack(hit.track);if(selected===id)refreshRaces();else setSelected(id);}}
 return <div className="shell"><header className="topbar"><a className="brand" href="/"><span className="brand-mark">l<span>q</span></span><span>ラボキュー<span className="brand-sub">RIDER DATA BANK</span></span></a><div className="top-status"><span className="live-dot"/> 成績データ 2026.10.31 まで</div></header>
 <main><div className="intro"><div><div className="eyebrow">ラボキューのワイド研究</div><h1>ワイドコロガシドカン</h1><p>ワイドを起点に5券種の買い目を組み、結果と開催日別の仮想収支を確認できます。</p></div><div className="dataset"><Database size={18}/><span><strong>{catalog?.summary.races.toLocaleString()||'45,462'}</strong> レース<span className="slash">/</span><strong>{catalog?.summary.riders.toLocaleString()||'2,313'}</strong> 選手</span></div></div>
 <nav className="scope-buttons wide-nav" aria-label="研究メニュー">{(['候補分析','過去検証'] as const).map(name=><button key={name} className={tab===name?'scope active':'scope'} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}</nav>
 {tab!=='候補分析'&&<WideWorkspace race={race}/>}
 <div hidden={tab!=='候補分析'}>
 <div className="workspace"><aside className="selector"><div className="panel-heading"><span className="step">01</span><h2>レースを指定</h2><button className="icon-button" title="出走表を再取得" aria-label="出走表を再取得" onClick={refreshRaces} disabled={!!busy}><RefreshCw size={16}/></button></div>
 <label className="field-label" htmlFor="race-date"><CalendarDays size={14}/> 開催日</label><input id="race-date" type="date" value={date} onInput={e=>changeDate(e.currentTarget.value)} min="2025-01-01" onChange={e=>{changeDate(e.target.value);}}/>
 <div className="field-label"><MapPin size={14}/> 競輪場 <span className="muted">{venues.length}場</span></div><div className="venues">{venues.map(v=><button key={v} className={track===v?'venue active':'venue'} onClick={()=>{setTrack(v);setSelected(races.find(r=>r.track===v)?.id||'');}}>{v.replace('競輪','')}{track===v?<Check size={14}/>:<ChevronRight size={14}/>}</button>)}{!venues.length&&<span className="muted">{busy?'開催情報を取得中…':'開催情報なし'}</span>}</div>
 <div className="field-label">レース番号</div><div className="race-buttons">{venueRaces.map(r=><button key={r.id} className={selected===r.id?'scope active':'scope'} aria-pressed={selected===r.id} onClick={()=>{if(selected===r.id)refreshRaces();else setSelected(r.id);}}>{r.no}R{hitRaces.has(r.id)?<span className="wide-hit-badge">✓ 的中</span>:missedRaces.has(r.id)&&<span className="wide-miss-badge">不的中</span>}{recommendedRaces.has(r.id)&&<span className="wide-recommended-badge">★ おすすめ</span>}</button>)}</div>
 <div className="select-tip"><Info size={14}/><span>選択すると自動で成績を計算します。</span></div><details className="id-input"><summary>URL・レースIDから指定</summary><label className="sr-only" htmlFor="race-id">レースURLまたはID</label><input id="race-id" value={rawId} onChange={e=>setRawId(e.target.value)} placeholder="KドリームスURL / 16桁のID" onKeyDown={e=>{if(e.key==='Enter')openId();}}/><button className="outline-button" onClick={openId}><Search size={14}/> このレースを開く</button></details>
 <div className="sidebar-note"><span className="label-mini">集計の基準</span><p>2025年1月1日から<br/>指定レースの<strong>前日まで</strong></p><small>最新収録日は2026年10月31日です。<br/>当日以降の結果は含めません。</small></div></aside>
 <section className="results" aria-live="polite">
 {contextualRace?.id===selected&&contextualRace?.date===date&&<LearnedRacePanel race={contextualRace} records={loaded}/>}
 {tab==='候補分析'&&<WideWorkspace race={races.find(r=>r.id===selected)??null} venueRaces={venueRaces} catalog={catalog??undefined} date={date} track={track} onRefresh={refreshRaces}/>}
 {error&&<div className="error-box" role="alert"><Info size={18}/><div>{error}<div className="error-actions"><button onClick={refreshRaces}>再取得する</button><button onClick={()=>changeDate('2026-10-31')}>収録最終日のレースを開く</button></div></div></div>}
 {busy&&<div className="loading"><LoaderCircle size={22} className="spin"/><span>{busy}</span></div>}
 {!race&&!busy&&!error&&<div className="empty"><Search size={30}/><h2>調べたいレースを選択</h2><p>左の開催日・競輪場・レース番号から選べます。</p></div>}
 {race&&race.id===selected&&race.date===date&&!busy&&<><div className="race-header"><div><div className="race-kicker">{race.date.replaceAll('-','.')}<span>{race.grade||'グレード未入力'}</span><span>{race.day}日目</span></div><h2>{race.track.replace('競輪','')} <span className="race-number">{race.no}<small>R</small></span><span className="race-kind">{resolvedRaceType(race)}</span></h2><div className="race-source">{race.source==='archive'?'保存済み出走表':'公開出走表から取得'} · {loaded.length}選手 <a href={race.url||`https://keirin.kdreams.jp/kaisai/${race.date.replaceAll('-','/')}/`} target="_blank" rel="noreferrer">出典 <ArrowUpRight size={12}/></a></div></div><button className="outline-button export" onClick={download}><Download size={15}/> 印・成績CSV</button></div>

 <RaceMarksOverview entries={currentEntries} axes={visibleAxes} basisLabel="ハルキュー現行75版・標準理論"/>
 <LinePanel race={race} onChange={setLineInfo}/>
 <div className="filter-card"><strong>ハルキューの項目別実績</strong><div className="scope-buttons">{visibleAxes.map(a=><button key={a.id} type="button" aria-pressed={activeAxis?.id===a.id} className={activeAxis?.id===a.id?'scope active':'scope'} onClick={()=>setStatsAxis(a.id)}>{a.name}</button>)}</div><p className="filter-hint">{start}から対象レース前日まで。同じ級区分・開催グレードへの追加限定は行いません。印と成績はハルキューの標準処理です。</p></div>
 <div className="table-heading"><h3>{activeAxis?.name}<span className="pill">{rows.length}選手</span></h3><span>率の分母は実出走数</span></div><div className="table-wrap"><table><thead><tr><th className="sticky-col">選手・印</th><th>実出走</th><th>1着</th><th>2着</th><th>3着</th><th>勝率</th><th>2連対率</th><th className="emphasis">3連対率</th></tr></thead><tbody>{rows.map(({entry:e,stats:s,matched})=><tr key={e.car}><td className="sticky-col"><div className="rider-cell"><span className={'car car-'+e.car}>{e.car}</span><div><strong><span className="inline-mark">{activeAxis?.rows.find(r=>r.entry.car===e.car)?.mark??'—'}</span>{e.name}</strong><small>{e.pref} / {e.term}期 / {e.class}{e.absent?' · 欠場':''}</small>{!matched&&<span className="no-match">成績データに未照合</span>}</div></div></td><td><strong>{s.starts}</strong><small className="unit">走</small></td><td>{s.first}</td><td>{s.second}</td><td>{s.third}</td><td>{percent(s.win)}</td><td>{percent(s.top2)}</td><td className="emphasis"><strong>{percent(s.top3)}</strong></td></tr>)}</tbody></table></div>
 <div className="table-foot"><span>— は印なし・資料不足・同評価による保留です。欠場・結果未確認は率の分母に含めません。</span></div>
 </>}
 <button className="help-toggle" onClick={()=>setShowHelp(x=>!x)} aria-expanded={showHelp}><Info size={15}/> 集計方法・収録データについて <ChevronRight size={14}/></button>{showHelp&&<div className="help-content"><p>勝率＝1着÷実出走数、2連対率＝1・2着÷実出走数、3連対率＝1〜3着÷実出走数。落車・失格・故障は実出走に含め、欠場・結果未確認は含めません。少数の実績は将来の確率を保証するものではありません。</p><p>選手は氏名・府県・期別で照合しています。公式登録番号による照合ではありません。レース種別は級と種別名で照合します。「決勝」など級を省略した表記は、そのレースの出走選手全員の級班を照合できた場合だけ統合します。S級・A級1、2班・チャレンジは区別します。同じ級の「一般」と「特一般」、「選抜」と「特選」はそれぞれ同じ種別として集計します。「初日特選」はこの統合に含めず別集計です。「予選＝特予選」「一予選＝一次予選」「二予＝二予選＝二次予選」「初特選＝初日特選」「特秀＝特別優秀」も同じ種別として集計します。二次予選A/B、番号付き種別、東西の区分、固有の冠名、アドバンスは個別の区分を残します。同周長は当場を含む同じ周長の競輪場を合算します。333mと335mは分けます。同ライン役割は先頭・番手・3番手以降・単騎で照合し、確認できない並びは除外します。役割・連係は保存済みの公開並び予想に基づく集計です。</p><p>2025年1月1日〜2026年10月31日の保存済み男子45,462レース・実出走323,391件が対象です。全国全レースの網羅は未確認で、格付け未入力3,381レースを含みます。開催グレードで絞ると未入力分は除外されます。同じ級区分の指定は、各選手が過去に走った当時の級班を現在の級区分と比較します。級班不明の記録はこの指定時に除外し、他グレード・他級区分で補いません。新しいレースの出走表を取得しても、成績の収録期間は自動延長されません。</p></div>}
 </section></div></div><footer><span>LABOQ <span className="muted">/</span> RIDER DATA BANK</span><span>実績を確かめ、レースを読む。</span></footer></main></div>;
}

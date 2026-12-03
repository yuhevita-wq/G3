export const EXTRA_AXES=[
 {id:'lineSize',name:'同ライン人数',description:'今回と同じ人数のラインに所属した実績。単騎は1人。'},
 {id:'formation',name:'同ライン構成',description:'3−2−2など、ライン人数の組み合わせが同じ実績。表示順は区別しません。'},
 {id:'divisions',name:'同分戦数',description:'ラインの本数が同じ実績。単騎も1本として数えます。'},
 {id:'field',name:'同車立て',description:'欠場を除いた実出走人数が同じ実績。過去の出走人数が不明な記録は除外。'},
 {id:'meetingDay',name:'同開催日目',description:'初日・2日目など、開催日目の番号が同じ実績。最終日への読み替えはしません。'},
 {id:'meetingGrade',name:'同開催グレード',description:'F1・F2・G3など同じ開催グレードの実績。グレード不明は除外。'},
 {id:'opponent',name:'同相手レベル',description:'相手全員のレース前90日2連対率の平均を10ポイント帯で照合。各相手5走以上が必要。競走得点の区分ではありません。'},
 {id:'linePower',name:'同ライン内の力関係',description:'レース前90日2連対率でライン内の上位・中位・下位・同評価を照合。各選手5走以上が必要。単騎は別区分。'},
 {id:'leaderType',name:'同先頭選手タイプ',description:'先頭選手のレース前90日の役割で、先頭が半数以上か未満かを照合。役割判明5走以上が必要で、単騎も分母に含みます。逃げ回数や脚質の実測ではありません。'},
 {id:'interval',name:'同出走間隔',description:'保存データ上の直前の実出走からの日数を1〜3・4〜7・8〜14・15〜28・29日以上で照合。未収録の出走があると実際の間隔と異なります。'},
 {id:'session',name:'同時間帯',description:'公開開催一覧のモーニング・昼・ナイター・ミッドナイト区分で照合。時刻の推測はしません。'},
 {id:'geometry',name:'同バンク形状',description:'仕様の適用期間が確認できる記録のみ。同周長かつ直線差5m以内・センターカント差2度以内・直線カント差1度以内。'},
] as const;
export type ExtraAxisId=typeof EXTRA_AXES[number]['id'];
const FULL_AXIS_CATALOG=[
 {id:'track',name:'同バンク',description:'同じ競輪場の実績。'},
 {id:'type',name:'同レース種別',description:'同じ級・レース種別の実績。'},
 {id:'length',name:'同周長',description:'同じバンク周長の実績。'},
 {id:'role',name:'同ライン役割',description:'先頭・番手・3番手以降・単騎が同じ実績。'},
 ...EXTRA_AXES,
] as const;
export const REMOVED_AXES=new Set(['track','lineSize','opponent','geometry']);
export const AXIS_CATALOG=FULL_AXIS_CATALOG.filter(a=>!REMOVED_AXES.has(a.id));
export type AxisId=typeof FULL_AXIS_CATALOG[number]['id'];
export const axisName=(id:string)=>AXIS_CATALOG.find(a=>a.id===id)?.name??id;
export function scopeForAxis(id:AxisId):import('./bank.ts').Scope{
 const base={track:false,type:false,day:false};
 if(id==='track'||id==='type'||id==='length'||id==='role')return {...base,[id]:true};
 return {...base,extra:id};
}
export function axisOfScope(scope:import('./bank.ts').Scope):AxisId|null{return scope.extra??(scope.track?'track':scope.type?'type':scope.length?'length':scope.role?'role':null);}

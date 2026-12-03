export type LineRole='lead'|'second'|'tail'|'solo';
export const ROLE_NAMES:Record<LineRole,string>={lead:'先頭',second:'番手',tail:'3番手以降',solo:'単騎'};
export const BANK_LENGTH_SOURCE='https://www.keirin.jp/pc/dfw/portal/guest/data/bankrecord/bankrecord.html';
const groups:Record<number,string[]>={
 333:['松戸','小田原','伊東','伊東温泉','富山','奈良','防府'],
 335:['前橋'],500:['宇都宮','大宮','高知'],
 400:['函館','青森','いわき平','弥彦','取手','西武園','京王閣','立川','川崎','平塚','静岡','名古屋','岐阜','大垣','豊橋','松阪','四日市','福井','向日町','京都向日町','和歌山','岸和田','玉野','広島','高松','小松島','松山','小倉','久留米','武雄','佐世保','別府','熊本']
};
const lengths=new Map(Object.entries(groups).flatMap(([length,names])=>names.map(name=>[name,Number(length)] as const)));
export function bankLength(track:string,date:string):number|null{
 // This verified master covers the project's 2025-2026 window, including new Kumamoto 400m.
 if(date<'2025-01-01'||date>'2026-12-31')return null;
 return lengths.get(track.replace(/競輪場?$|競輪$/u,'').trim())??null;
}
export function roleOfCar(lines:number[][]|null|undefined,car:number):LineRole|null{
 if(!lines?.length||lines.some(l=>!l.length))return null;
 const flat=lines.flat();if(flat.some(c=>!Number.isInteger(c)||c<1||c>9)||new Set(flat).size!==flat.length)return null;
 const line=lines.find(l=>l.includes(car));if(!line)return null;
 const position=line.indexOf(car);return line.length===1?'solo':position===0?'lead':position===1?'second':'tail';
}

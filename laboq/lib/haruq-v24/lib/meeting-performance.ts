import evidence from './meeting-performance-data.json' with {type:'json'};
export {evidence as MEETING_PERFORMANCE};
export function meetingPerformance(track:string){
 return {conditions:evidence.conditions.filter(row=>row.track===track),ledger:[...evidence.ledger.discovery,...evidence.ledger.confirmation].filter(row=>row.track===track).sort((a,b)=>b.start.localeCompare(a.start))};
}

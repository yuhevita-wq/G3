import type {History,Race} from './bank.ts';
export function isNineRiderRace(race:Pick<Race,'entries'>){return race.entries?.filter(e=>!e.absent).length===9;}
// Only a complete nine-starter historical roster establishes nine-rider evidence.
// Unknown rosters and races with withdrawals never borrow seven-rider statistics.
export function isNineRiderHistory(h:History){const peers=h[17];return h[6]===1&&peers?.length===8&&new Set(peers.map(p=>p[0])).size===8&&peers.every(p=>p[2]===1);}

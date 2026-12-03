export type LaboqPairMode='baseline'|'split_first'|'outside_first'|'combined';
export type LaboqMode='baseline'|'split_first'|'combined';
export type SourceForm={id:string;pair:[number,number];thirdCandidates:number[]};
export const MODES:Readonly<{BASELINE:'baseline';SPLIT_FIRST:'split_first';OUTSIDE_FIRST:'outside_first';COMBINED:'combined'}>;
export function buildLaboqTickets(sourceForms:SourceForm[],options?:{mode?:LaboqPairMode;strictTopTwoPairs?:boolean}):{
 mode:LaboqPairMode;strictTopTwoPairs:boolean;tickets:string[];ticketCount:number;
 byForm:{id:string;label:string;ticketKeys:string[]}[];sourceFormCount:number;excludedTopTwoPairs:string[];
};
export function compositeOdds(tickets:string[],oddsByTicket:Record<string,number>):number|null;
export function hitStatus(tickets:string[],confirmedFinishTriple:number[]|null):boolean|null;

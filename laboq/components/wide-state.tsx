'use client';

import {createContext,useContext,useState,type ReactNode} from 'react';

type Tab='候補分析'|'過去検証';

function useWideData(){
 const [tab,setTab]=useState<Tab>('候補分析');
 const [hitRaceKeys,setHitRaceKeys]=useState('');
 const [missedRaceKeys,setMissedRaceKeys]=useState('');
 const [recommendedRaceKeys,setRecommendedRaceKeys]=useState('');
 return {tab,setTab,hitRaceKeys,setHitRaceKeys,missedRaceKeys,setMissedRaceKeys,recommendedRaceKeys,setRecommendedRaceKeys};
}

const WideContext=createContext<ReturnType<typeof useWideData>|null>(null);
export function WideProvider({children}:{children:ReactNode}){
 return <WideContext.Provider value={useWideData()}>{children}</WideContext.Provider>;
}
export function useWideStatus(){return useContext(WideContext)!;}

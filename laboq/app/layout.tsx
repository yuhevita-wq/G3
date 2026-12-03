import type { Metadata } from 'next';
import './globals.css';
export const metadata:Metadata={title:'ラボキュー | ワイドコロガシドカン',description:'ワイドの候補分析、確定払戻によるコロガシ台帳、過去検証。',icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ja"><body>{children}</body></html>;}

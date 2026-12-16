import './globals.css';
import TactileFeedbackProvider from '@/components/TactileFeedbackProvider';
export const metadata={title:'The Terminal',description:'A calm, unified submissions workspace'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><TactileFeedbackProvider />{children}</body></html>}

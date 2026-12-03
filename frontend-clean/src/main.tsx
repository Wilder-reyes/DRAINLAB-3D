import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import './theme/tokens.css';
import './theme/workspace.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import {AppShell} from '@/components/layout/AppShell';
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><AppShell/></React.StrictMode>);

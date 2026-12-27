import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PlopProvider } from '@plop-ui/react';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '@plop-ui/fonts/fonts.css';
import './styles.css';
import { App } from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PlopProvider surface="poster" theme="light" haptics={false} toaster={false}>
      <App />
    </PlopProvider>
  </StrictMode>,
);

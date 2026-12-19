import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { SessionProvider } from './lib/session';
import { BasketProvider } from './lib/basket';
import { ToastProvider } from './components/Toast';
import { LanguageRoot } from './components/Language';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <LanguageRoot>
          <ToastProvider>
            <BasketProvider>
              <App />
            </BasketProvider>
          </ToastProvider>
        </LanguageRoot>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);

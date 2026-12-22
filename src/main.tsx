import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import './index.css';
import App from './App';
import { ContentProvider } from './data/content/ContentContext';
import { ProgressProvider } from './data/progress/ProgressContext';
import { SpeakerProvider } from './speech/SpeakerContext';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <ContentProvider>
        <ProgressProvider>
          <SpeakerProvider>
            <App />
          </SpeakerProvider>
        </ProgressProvider>
      </ContentProvider>
    </BrowserRouter>
  </StrictMode>,
);

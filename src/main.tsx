import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/unbounded';
import './index.css';
import './sim/runtimeController'; // registers runtime + debug hooks
import { audio } from './sim/audioEngine';
import { initCloud } from './cloud/firebase';
import App from './App';

initCloud();

const unlock = () => audio.unlock();
window.addEventListener('pointerdown', unlock, { once: true });
window.addEventListener('keydown', unlock, { once: true });
window.addEventListener('zap:unlock-audio', unlock);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

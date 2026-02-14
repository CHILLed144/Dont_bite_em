import './styles.css';
import { mountViewportDebug } from './features/viewportDebug/ViewportDebug';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('Missing #app root element.');
}

const cleanup = mountViewportDebug(app);

window.addEventListener('beforeunload', () => {
  cleanup();
});

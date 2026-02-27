import './styles.css';
import { mountDemoRoute } from './app/routes/demoRoute';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('Missing #app root element.');
}

const content = document.createElement('main');
content.className = 'app-content';
app.replaceChildren(content);
const cleanupActiveRoute = mountDemoRoute(content);

window.addEventListener('beforeunload', () => {
  cleanupActiveRoute?.();
});

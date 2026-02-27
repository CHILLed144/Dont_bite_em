import './styles.css';
import { mountDebugRoute } from './app/routes/debugRoute';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('Missing #app root element.');
}

const content = document.createElement('main');
content.className = 'app-content';
app.replaceChildren(content);
const cleanupActiveRoute = mountDebugRoute(content);

window.addEventListener('beforeunload', () => {
  cleanupActiveRoute?.();
});

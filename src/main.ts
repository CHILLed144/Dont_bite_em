import './styles.css';
import { mountDebugRoute } from './app/routes/debugRoute';
import { mountDemoRoute } from './app/routes/demoRoute';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('Missing #app root element.');
}

type AppRoute = 'demo' | 'debug';

let activeRoute: AppRoute = 'demo';
let cleanupActiveRoute: (() => void) | null = null;

const shell = document.createElement('div');
shell.className = 'app-shell';

const nav = document.createElement('nav');
nav.className = 'app-nav';

const demoTab = document.createElement('button');
demoTab.type = 'button';
demoTab.textContent = 'Demo';

const debugTab = document.createElement('button');
debugTab.type = 'button';
debugTab.textContent = 'Debug';

nav.append(demoTab, debugTab);

const content = document.createElement('main');
content.className = 'app-content';

shell.append(nav, content);
app.replaceChildren(shell);

function applyTabState(route: AppRoute): void {
  demoTab.classList.toggle('is-active', route === 'demo');
  debugTab.classList.toggle('is-active', route === 'debug');
}

function mountRoute(route: AppRoute): void {
  cleanupActiveRoute?.();
  cleanupActiveRoute = route === 'demo' ? mountDemoRoute(content) : mountDebugRoute(content);
  activeRoute = route;
  applyTabState(route);
}

demoTab.addEventListener('click', () => {
  if (activeRoute !== 'demo') {
    mountRoute('demo');
  }
});

debugTab.addEventListener('click', () => {
  if (activeRoute !== 'debug') {
    mountRoute('debug');
  }
});

mountRoute('demo');

window.addEventListener('beforeunload', () => {
  cleanupActiveRoute?.();
});

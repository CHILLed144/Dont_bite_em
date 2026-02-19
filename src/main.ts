import './styles.css';
import { mountViewportDebug } from './features/viewportDebug/ViewportDebug';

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

function mountDemo(root: HTMLElement): () => void {
  const title = document.createElement('h1');
  title.textContent = 'Demo';

  const blurb = document.createElement('p');
  blurb.textContent = 'Deliverable experience route. Debug tools are available in the Debug tab.';

  root.replaceChildren(title, blurb);

  return () => {
    root.replaceChildren();
  };
}

function applyTabState(route: AppRoute): void {
  demoTab.classList.toggle('is-active', route === 'demo');
  debugTab.classList.toggle('is-active', route === 'debug');
}

function mountRoute(route: AppRoute): void {
  cleanupActiveRoute?.();
  cleanupActiveRoute = route === 'demo' ? mountDemo(content) : mountViewportDebug(content);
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

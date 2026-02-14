import { appMessage } from './runtime/appMessage';
import './styles.css';

const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.textContent = appMessage();
}

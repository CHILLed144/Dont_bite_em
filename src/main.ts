import './styles.css';
import { mountCameraDebug } from './features/cameraDebug/CameraDebug';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('Missing #app root element.');
}

const cleanup = mountCameraDebug(app);

window.addEventListener('beforeunload', () => {
  cleanup();
});

import { mountCameraDebug } from '../../features/cameraDebug/CameraDebug';
import { mountViewportDebug } from '../../features/viewportDebug/ViewportDebug';
import { isDebugLoggingEnabled, setDebugLoggingEnabled } from '../../runtime/debugLogger';

type DebugTool = 'viewport' | 'camera';

export function mountDebugRoute(root: HTMLElement): () => void {
  const previousDebugLogging = isDebugLoggingEnabled();
  setDebugLoggingEnabled(true);

  let activeTool: DebugTool = 'viewport';
  let cleanupTool: (() => void) | null = null;

  const shell = document.createElement('div');
  shell.className = 'debug-shell';

  const nav = document.createElement('nav');
  nav.className = 'debug-nav';

  const viewportTab = document.createElement('button');
  viewportTab.type = 'button';
  viewportTab.textContent = 'ViewportDebug';

  const cameraTab = document.createElement('button');
  cameraTab.type = 'button';
  cameraTab.textContent = 'CameraDebug';

  nav.append(viewportTab, cameraTab);

  const content = document.createElement('section');
  content.className = 'debug-content';

  shell.append(nav, content);
  root.replaceChildren(shell);

  const applyTabState = (tool: DebugTool): void => {
    viewportTab.classList.toggle('is-active', tool === 'viewport');
    cameraTab.classList.toggle('is-active', tool === 'camera');
  };

  const mountTool = (tool: DebugTool): void => {
    cleanupTool?.();
    cleanupTool = tool === 'viewport' ? mountViewportDebug(content) : mountCameraDebug(content);
    activeTool = tool;
    applyTabState(tool);
  };

  const handleViewportClick = (): void => {
    if (activeTool !== 'viewport') {
      mountTool('viewport');
    }
  };

  const handleCameraClick = (): void => {
    if (activeTool !== 'camera') {
      mountTool('camera');
    }
  };

  viewportTab.addEventListener('click', handleViewportClick);
  cameraTab.addEventListener('click', handleCameraClick);

  mountTool('viewport');

  return () => {
    viewportTab.removeEventListener('click', handleViewportClick);
    cameraTab.removeEventListener('click', handleCameraClick);
    cleanupTool?.();
    root.replaceChildren();
    setDebugLoggingEnabled(previousDebugLogging);
  };
}

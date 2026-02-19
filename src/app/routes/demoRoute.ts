export function mountDemoRoute(root: HTMLElement): () => void {
  const title = document.createElement('h1');
  title.textContent = 'Demo';

  const blurb = document.createElement('p');
  blurb.textContent = 'Deliverable experience route. Debug tools are available in the Debug tab.';

  root.replaceChildren(title, blurb);

  return () => {
    root.replaceChildren();
  };
}

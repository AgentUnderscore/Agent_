/**
 * When to use: browser_snapshot(format="html") — a page-side script that bakes
 * live form values into attributes and, when asked, inlines open shadow roots.
 */
export function renderedHtmlScript(pierceShadowDom: boolean): string {
  return `(() => {
  const pierce = ${pierceShadowDom ? 'true' : 'false'};
  const root = document.body || document.documentElement;
  const clone = root.cloneNode(true);
  const liveInputs = root.querySelectorAll('input, textarea, select');
  const cloneInputs = clone.querySelectorAll('input, textarea, select');
  for (let i = 0; i < liveInputs.length; i++) {
    const live = liveInputs[i];
    const target = cloneInputs[i];
    if (!target) continue;
    if (live.type === 'checkbox' || live.type === 'radio') {
      if (live.checked) target.setAttribute('checked', '');
      else target.removeAttribute('checked');
    } else if (live.value) {
      target.setAttribute('value', live.value);
    }
  }
  if (pierce) {
    const sources = Array.from(root.querySelectorAll('*'));
    const clones = Array.from(clone.querySelectorAll('*'));
    for (let i = 0; i < sources.length; i++) {
      const shadow = sources[i].shadowRoot;
      const target = clones[i];
      if (!shadow || !target) continue;
      const wrapper = document.createElement('div');
      wrapper.setAttribute('data-shadow-root', 'open');
      wrapper.innerHTML = shadow.innerHTML;
      target.appendChild(wrapper);
    }
  }
  return clone.innerHTML;
})()`
}

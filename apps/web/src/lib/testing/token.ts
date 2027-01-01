/**
 * Computed value of a color token under the given scheme, for comparing
 * against a component in browser tests. The test must import `app.css`.
 */
export function token(scheme: 'light' | 'dark', name: `--color-${string}`) {
  const probe = document.createElement('span');
  probe.style.colorScheme = scheme;
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

/** Test helpers: fail with a clear message instead of a non-null assertion. */
export function query<T extends Element = Element>(
  root: ParentNode,
  selector: string,
): T {
  const found = root.querySelector<T>(selector);
  expect(found, `missing element: ${selector}`).not.toBeNull();
  return found as T;
}

/** Narrows a value the test expects to exist (e.g. the result of `find`). */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  expect(value, `missing ${what}`).toBeDefined();
  expect(value, `missing ${what}`).not.toBeNull();
  return value as T;
}

/** The button whose text contains `text`. */
export function button(root: ParentNode, text: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(text),
  );
  return must(found, `button «${text}»`);
}

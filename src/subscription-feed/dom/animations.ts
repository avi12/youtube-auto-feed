export function nextFrame() {
  return new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
}

// Ends once every write has, a failed one included, so nothing later starts on top of an animation still playing.
export async function finishAll(writes: Promise<void>[]) {
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

export function isInViewport(element: Element) {
  const { bottom, top } = element.getBoundingClientRect();
  return bottom > 0 && top < innerHeight;
}

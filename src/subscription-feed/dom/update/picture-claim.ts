// Several painters can want a new picture on the same element at once: a metadata update, the content
// watch, the next poll. Whichever was asked for last wins, however long each takes to download, so a slow
// older picture never lands on top of a newer one.

const latestOrderByPicture = new WeakMap<object, number>();
let claimCount = 0;

// Takes a place in line for an element's picture. The returned function answers whether the caller may
// paint, and asking also shuts out everyone earlier in line; ask it again after every wait. A caller that
// finds it has nothing to paint never asks, which leaves an earlier picture free to land.
export function createPictureClaim(elPicture: object) {
  claimCount++;
  const order = claimCount;
  return () => {
    const latestOrder = latestOrderByPicture.get(elPicture) ?? 0;
    if (latestOrder > order) {
      return false;
    }

    latestOrderByPicture.set(elPicture, order);
    return true;
  };
}

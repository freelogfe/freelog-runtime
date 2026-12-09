import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

/**
 * Call after opening the view in a Playwright page. Container must be the
 * actual scrollport, and tail a short element at the end of its content.
 * Touch requires Chromium and a browser context created with hasTouch: true.
 */
export async function checkScroll({ page, container, tail, input, maxGestures = 24 }) {
  assert.ok(input === 'wheel' || input === 'touch', 'Choose wheel or touch');
  assert.ok(Number.isSafeInteger(maxGestures) && maxGestures > 0, 'Invalid gesture limit');
  await container.waitFor({ state: 'visible' });
  await tail.waitFor({ state: 'attached' });

  const before = await readScroll(container);
  assert.ok(before.extent > before.height, 'Use content longer than the scrollport');
  assert.ok(before.top < before.extent - before.height, 'Start the view before the end');
  assert.ok(!await tailVisible(tail), 'The end marker must start outside the visible area');

  const cdp = input === 'touch' ? await page.context().newCDPSession(page) : null;
  try {
    for (let gesture = 1; gesture <= maxGestures; gesture++) {
      const area = await inputArea(page, container);
      const oldTop = (await readScroll(container)).top;
      await scrollInput(page, area, cdp);
      const after = await waitForMovement(container, oldTop);
      assert.ok(after.top > oldTop, `The intended scrollport did not move after ${input} input`);
      if (await tailVisible(tail)) {
        return { input, before, after, gestures: gesture, tailVisible: true };
      }
    }
  } finally {
    await cdp?.detach();
  }

  assert.fail(`The end marker never became visible after ${maxGestures} ${input} gestures`);
}

function readScroll(container) {
  return container.evaluate((element) => {
    const document = element.ownerDocument;
    const isDocumentScrollport = element === document.scrollingElement;
    return {
      top: element.scrollTop,
      height: isDocumentScrollport ? document.defaultView.innerHeight : element.clientHeight,
      extent: element.scrollHeight,
    };
  });
}

async function waitForMovement(container, oldTop) {
  const deadline = Date.now() + 1250;
  let metrics = await readScroll(container);
  do {
    await delay(65);
    const next = await readScroll(container);
    if (next.top > oldTop && next.top === metrics.top) return next;
    metrics = next;
  } while (Date.now() < deadline);
  return metrics;
}

function tailVisible(tail) {
  return tail.evaluate((element) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error('Could not observe the end marker'));
    }, 1500);
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      observer.disconnect();
      resolve(entry.isIntersecting && entry.intersectionRatio >= 0.6);
    });
    observer.observe(element);
  }));
}

async function inputArea(page, container) {
  const box = await container.boundingBox();
  assert.ok(box, 'Could not locate the scrollport on the page');
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const left = Math.max(0, box.x);
  const right = Math.min(viewport.width, box.x + box.width);
  const top = Math.max(0, box.y);
  const bottom = Math.min(viewport.height, box.y + box.height);
  assert.ok(right > left && bottom - top >= 40, 'Scrollport has no usable area in the viewport');
  return { x: (left + right) / 2, top, height: bottom - top };
}

async function scrollInput(page, area, cdp) {
  if (!cdp) {
    await page.mouse.move(area.x, area.top + area.height / 2);
    await page.mouse.wheel(0, Math.round(area.height * 0.8));
    return;
  }

  const point = (fraction) => [{ x: area.x, y: area.top + area.height * fraction }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0.85) });
  try {
    for (let step = 1; step <= 10; step++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: point(0.85 - 0.07 * step),
      });
    }
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
}

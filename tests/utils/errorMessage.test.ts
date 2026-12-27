import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getApiErrorText,
  getErrorMessage,
  isAbortError,
} from '../../src/utils/formatting/errorMessage.ts';

test('getErrorMessage reads errors, plugin rejections and strings', () => {
  assert.equal(getErrorMessage(new Error('No signal')), 'No signal');
  assert.equal(getErrorMessage({ message: 'Denied' }), 'Denied');
  assert.equal(getErrorMessage('Timed out'), 'Timed out');
});

test('getErrorMessage uses the fallback when there is no text to show', () => {
  for (const error of [
    null,
    undefined,
    {},
    { message: 42 },
    ' ',
    new Error(),
  ]) {
    assert.equal(getErrorMessage(error, 'Try again.'), 'Try again.');
  }
});

test('getApiErrorText ignores replies without an error text', () => {
  assert.equal(
    getApiErrorText({ error: 'Too many requests' }, 'x'),
    'Too many requests'
  );
  for (const reply of [null, [], '<html>', { error: { code: 1 } }]) {
    assert.equal(getApiErrorText(reply, 'Request failed'), 'Request failed');
  }
});

test('isAbortError knows an aborted request', () => {
  assert.equal(isAbortError(new DOMException('Aborted', 'AbortError')), true);
  assert.equal(isAbortError(new Error('AbortError')), false);
  assert.equal(isAbortError(null), false);
});

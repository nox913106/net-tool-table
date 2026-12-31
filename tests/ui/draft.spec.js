/* A form that stays open while others change what it was made from (ui/src/draft.js): no browser needed. */
const { test, expect } = require('playwright/test');

const start = async stored => {
  const { follow } = await import('../../ui/src/draft.js');
  const form = { ...stored };
  return { form, draft: follow(form, stored) };
};

test('a field that was not touched follows, another keeps what was typed', async () => {
  const { form, draft } = await start({ a: 1, b: 2, days: [1] });
  form.b = 20;
  draft.take({ a: 5, b: 6, days: [1, 2] });
  expect(form).toEqual({ a: 5, b: 20, days: [1, 2] });
  draft.take({ a: 7, b: 8, days: [1, 2] });
  expect(form).toEqual({ a: 7, b: 20, days: [1, 2] });
});

test('typed back to what is stored now: follows again', async () => {
  const { form, draft } = await start({ a: 1 });
  form.a = 2;
  draft.take({ a: 3 });
  form.a = 3;
  draft.take({ a: 4 });
  expect(form.a).toBe(4);
});

test('after a save it stays as it was typed, and follows from then on', async () => {
  const { form, draft } = await start({ days: 14, time: '03:30' });
  form.days = '30';
  draft.saved({ ...form }, { days: 30, time: '03:30' });
  expect(form.days).toBe('30');
  draft.take({ days: 30, time: '03:30' });                    // told of its own save
  expect(form.days).toBe('30');
  draft.take({ days: 7, time: '04:00' });
  expect(form).toEqual({ days: 7, time: '04:00' });
});

test('typed while it was being saved: stays, and does not follow', async () => {
  const { form, draft } = await start({ a: 'x' });
  form.a = 'xy';
  const sent = { ...form };
  form.a = 'xyz';
  draft.saved(sent, { a: 'xy' });
  draft.take({ a: 'xy' });
  draft.take({ a: 'q' });
  expect(form.a).toBe('xyz');
});

test('somebody else saves while this is on its way: in the end the form shows what is stored', async () => {
  for (const last of ['mine', 'theirs']) {
    const { form, draft } = await start({ a: 1, b: 1 });
    form.b = 9;
    const sent = { ...form };                                  // a: 1 goes with it
    draft.take({ a: 2, b: 1 });                                // theirs is read first
    draft.saved(sent, { a: 1, b: 9 });
    const stored = { a: last === 'mine' ? 1 : 2, b: 9 };
    draft.take(stored);
    expect(form).toEqual(stored);
  }
});

test('what was handed over is not the form itself', async () => {
  const now = { days: [6] }, { form, draft } = await start({ days: [1] });
  draft.take(now);
  form.days.push(7);
  expect(now.days).toEqual([6]);
  draft.take({ days: [2] });
  expect(form.days).toEqual([6, 7]);
});
